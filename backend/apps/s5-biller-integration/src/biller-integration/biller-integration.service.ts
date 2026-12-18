import {
  BadGatewayException,
  GatewayTimeoutException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { BillerCallOutcome } from '@prisma/client';
import { BillerRepository } from '../biller-catalog/repositories/biller.repository';
import { BillerServiceRepository } from '../biller-catalog/repositories/biller-service.repository';
import { ServiceInputFieldRepository } from '../biller-catalog/repositories/service-input-field.repository';
import type {
  BillerAdapterContext,
  BillerFieldInput,
  BillerInquiryResult,
  BillerPayResult,
  BillerStatusResult,
} from './adapters/biller-adapter.adapter';
import { BillerAdapterFactory } from './biller-adapter-factory.service';
import { BillerTimeoutError } from './ports/biller-http-client.port';
import { BillerCallRepository } from './repositories/biller-call.repository';
import { BillerCircuitOpenError, ResilienceGuard } from './resilience-guard.service';

export interface ServiceCatalogMetadata {
  billerId: string;
  billerCode: string;
  billerEnabled: boolean;
  settlementCycle: 'REAL_TIME' | 'BATCH';
  protocol: string;
  adapterKey: string;
  timeoutMs: number;
  serviceId: string;
  serviceCode: string;
  serviceEnabled: boolean;
  inputFields: Array<{
    fieldName: string;
    dataType: 'STRING' | 'NUMBER' | 'PHONE';
    required: boolean;
    validationRegex: string | null;
    displayOrder: number;
  }>;
}

const sha256 = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

@Injectable()
export class BillerIntegrationService {
  constructor(
    private readonly billers: BillerRepository,
    private readonly services: BillerServiceRepository,
    private readonly fields: ServiceInputFieldRepository,
    private readonly calls: BillerCallRepository,
    private readonly factory: BillerAdapterFactory,
    private readonly resilience: ResilienceGuard,
  ) {}

  async getServiceMetadataById(serviceId: string): Promise<ServiceCatalogMetadata> {
    const service = await this.services.findById(serviceId);
    if (!service) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Biller service not found.' });
    }
    return this.getServiceMetadata(service.billerId, service.serviceId);
  }

  async getServiceMetadata(billerId: string, serviceId: string): Promise<ServiceCatalogMetadata> {
    const biller = await this.billers.findById(billerId);
    if (!biller) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Biller not found.' });
    }
    const service = await this.services.findOwned(billerId, serviceId);
    if (!service) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Biller service not found.' });
    }
    const inputFields = await this.fields.findByService(serviceId);
    return {
      billerId: biller.billerId,
      billerCode: biller.code,
      billerEnabled: biller.enabled,
      settlementCycle: biller.settlementCycle,
      protocol: biller.protocol,
      adapterKey: biller.adapterKey,
      timeoutMs: biller.timeoutMs,
      serviceId: service.serviceId,
      serviceCode: service.code,
      serviceEnabled: service.enabled,
      inputFields: inputFields.map((field) => ({
        fieldName: field.fieldName,
        dataType: field.dataType,
        required: field.required,
        validationRegex: field.validationRegex ?? null,
        displayOrder: field.displayOrder,
      })),
    };
  }

  async inquire(input: {
    billerId: string;
    serviceId: string;
    fields: BillerFieldInput[];
  }): Promise<BillerInquiryResult> {
    const { context, protocol, adapterKey } = await this.resolveEnabled(
      input.billerId,
      input.serviceId,
    );
    const adapter = this.factory.resolve(protocol, adapterKey);
    const started = Date.now();
    const requestHash = sha256(input);

    try {
      const result = await this.resilience.execute(context.billerCode, () =>
        adapter.inquire(context, input.fields),
      );
      await this.recordCall(
        input.billerId,
        null,
        'INQUIRY',
        'SUCCESS',
        undefined,
        requestHash,
        sha256(result),
        started,
      );
      return result;
    } catch (error) {
      const outcome: BillerCallOutcome =
        error instanceof BillerTimeoutError
          ? 'TIMEOUT'
          : error instanceof UnprocessableEntityException
            ? 'REFUSAL'
            : 'ERROR';
      await this.recordCall(
        input.billerId,
        null,
        'INQUIRY',
        outcome,
        undefined,
        requestHash,
        undefined,
        started,
      );
      if (error instanceof BillerTimeoutError) {
        throw new GatewayTimeoutException({
          code: 'BILLER_TIMEOUT',
          message: 'Biller inquiry timed out.',
        });
      }
      if (error instanceof BillerCircuitOpenError) {
        throw new BadGatewayException({
          code: 'BILLER_UNAVAILABLE',
          message: error.message,
        });
      }
      if (error instanceof UnprocessableEntityException || error instanceof BadGatewayException) {
        throw error;
      }
      throw new BadGatewayException({
        code: 'BILLER_UNAVAILABLE',
        message: error instanceof Error ? error.message : 'Biller inquiry failed.',
      });
    }
  }

  async pay(input: {
    paymentRef: string;
    billerId: string;
    serviceId: string;
    amountEgp: string;
    fields: BillerFieldInput[];
  }): Promise<BillerPayResult> {
    const { context, protocol, adapterKey } = await this.resolveEnabled(
      input.billerId,
      input.serviceId,
    );
    const adapter = this.factory.resolve(protocol, adapterKey);
    const started = Date.now();
    const requestHash = sha256(input);

    try {
      const result = await this.resilience.execute(context.billerCode, () =>
        adapter.pay(context, {
          paymentRef: input.paymentRef,
          amountEgp: input.amountEgp,
          fields: input.fields,
        }),
      );
      const outcome: BillerCallOutcome =
        result.outcome === 'REFUSAL'
          ? 'REFUSAL'
          : result.outcome === 'TIMEOUT'
            ? 'TIMEOUT'
            : result.outcome === 'ERROR'
              ? 'ERROR'
              : 'SUCCESS';
      await this.recordCall(
        input.billerId,
        input.paymentRef,
        'PAYMENT',
        outcome,
        result.externalReference,
        requestHash,
        sha256(result),
        started,
      );
      return result;
    } catch (error) {
      await this.recordCall(
        input.billerId,
        input.paymentRef,
        'PAYMENT',
        'ERROR',
        undefined,
        requestHash,
        undefined,
        started,
      );
      return {
        outcome: 'ERROR',
        reason: error instanceof Error ? error.message : 'Biller dispatch error',
      };
    }
  }

  async queryStatus(input: {
    paymentRef: string;
    billerId: string;
    serviceId: string;
    externalReference: string;
  }): Promise<BillerStatusResult> {
    const { context, protocol, adapterKey } = await this.resolveEnabled(
      input.billerId,
      input.serviceId,
    );
    const adapter = this.factory.resolve(protocol, adapterKey);
    const started = Date.now();
    const requestHash = sha256(input);

    try {
      const result = await this.resilience.execute(context.billerCode, () =>
        adapter.queryStatus(context, input.externalReference),
      );
      const outcome: BillerCallOutcome =
        result.outcome === 'REFUSAL'
          ? 'REFUSAL'
          : result.outcome === 'TIMEOUT'
            ? 'TIMEOUT'
            : result.outcome === 'ERROR'
              ? 'ERROR'
              : 'SUCCESS';
      await this.recordCall(
        input.billerId,
        input.paymentRef,
        'STATUS_QUERY',
        outcome,
        result.externalReference ?? input.externalReference,
        requestHash,
        sha256(result),
        started,
      );
      return result;
    } catch (error) {
      await this.recordCall(
        input.billerId,
        input.paymentRef,
        'STATUS_QUERY',
        'ERROR',
        input.externalReference,
        requestHash,
        undefined,
        started,
      );
      return {
        outcome: 'ERROR',
        externalReference: input.externalReference,
        reason: error instanceof Error ? error.message : 'Status query failed',
      };
    }
  }

  private async resolveEnabled(billerId: string, serviceId: string) {
    const biller = await this.billers.findById(billerId);
    if (!biller) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Biller not found.' });
    }
    const service = await this.services.findOwned(billerId, serviceId);
    if (!service) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Biller service not found.' });
    }
    if (!biller.enabled || !service.enabled) {
      throw new UnprocessableEntityException({
        code: 'BILLER_DISABLED',
        message: 'Biller or service is disabled.',
      });
    }
    const context: BillerAdapterContext = {
      billerId: biller.billerId,
      billerCode: biller.code,
      serviceCode: service.code,
      timeoutMs: biller.timeoutMs,
    };
    return { context, protocol: biller.protocol, adapterKey: biller.adapterKey };
  }

  private async recordCall(
    billerId: string,
    paymentRef: string | null,
    direction: 'INQUIRY' | 'PAYMENT' | 'STATUS_QUERY',
    outcome: BillerCallOutcome,
    externalReference: string | undefined,
    requestHash: string,
    responseHash: string | undefined,
    startedAtMs: number,
  ): Promise<void> {
    await this.calls.create({
      biller: { connect: { billerId } },
      paymentRef,
      direction,
      outcome,
      externalReference: externalReference ?? null,
      requestHash,
      responseHash: responseHash ?? null,
      attemptedAt: new Date(startedAtMs),
      latencyMs: Math.max(0, Date.now() - startedAtMs),
    });
  }
}
