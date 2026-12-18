import { BadGatewayException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { ConfigService, Money } from '@paylink/platform';
import {
  BillerAdapter,
  type BillerAdapterContext,
  type BillerFieldInput,
  type BillerInquiryResult,
  type BillerPayCommand,
  type BillerPayResult,
  type BillerStatusResult,
} from './biller-adapter.adapter';
import { BillerHttpClient, BillerTimeoutError } from '../ports/biller-http-client.port';

const xmlTag = (xml: string, tag: string): string | undefined => {
  const match = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i').exec(xml);
  return match?.[1]?.trim();
};

const escapeXml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

@Injectable()
export class AquaCoAdapter extends BillerAdapter {
  constructor(
    private readonly http: BillerHttpClient,
    private readonly config: ConfigService,
  ) {
    super();
  }

  private baseUrl(): string {
    return (
      this.config.get<string>('AQUACO_URL') ??
      process.env.AQUACO_URL ??
      'http://127.0.0.1:4102'
    ).replace(/\/$/, '');
  }

  async inquire(
    context: BillerAdapterContext,
    fields: BillerFieldInput[],
  ): Promise<BillerInquiryResult> {
    const fieldsXml = fields
      .map((f) => `<Field name="${escapeXml(f.fieldName)}">${escapeXml(f.value)}</Field>`)
      .join('');
    const envelope = `<InquiryRequest><ServiceCode>${escapeXml(context.serviceCode)}</ServiceCode>${fieldsXml}</InquiryRequest>`;

    const response = await this.http.request(`${this.baseUrl()}/soap`, {
      method: 'POST',
      headers: { 'content-type': 'application/xml' },
      body: envelope,
      timeoutMs: context.timeoutMs,
    });
    const fault = xmlTag(response.body, 'FaultReason') ?? xmlTag(response.body, 'FaultCode');
    if (response.status >= 400 && response.status < 500) {
      throw new UnprocessableEntityException({
        code: 'INVALID_FIELD_VALUE',
        message: fault ?? 'AquaCo rejected inquiry.',
      });
    }
    const amount = xmlTag(response.body, 'AmountEgp');
    if (response.status >= 500 || !amount) {
      throw new BadGatewayException({
        code: 'BILLER_UNAVAILABLE',
        message: fault ?? 'AquaCo inquiry failed.',
      });
    }
    return { amountEgp: Money.from(amount).amount, currency: 'EGP' };
  }

  async pay(context: BillerAdapterContext, command: BillerPayCommand): Promise<BillerPayResult> {
    const fieldsXml = command.fields
      .map((f) => `<Field name="${escapeXml(f.fieldName)}">${escapeXml(f.value)}</Field>`)
      .join('');
    const envelope = `<PaymentRequest><PaymentRef>${escapeXml(command.paymentRef)}</PaymentRef><ServiceCode>${escapeXml(context.serviceCode)}</ServiceCode><AmountEgp>${escapeXml(command.amountEgp)}</AmountEgp>${fieldsXml}</PaymentRequest>`;

    try {
      const response = await this.http.request(`${this.baseUrl()}/soap`, {
        method: 'POST',
        headers: { 'content-type': 'application/xml' },
        body: envelope,
        timeoutMs: context.timeoutMs,
      });
      const status = xmlTag(response.body, 'Status');
      const ref = xmlTag(response.body, 'ExternalReference');
      const fault = xmlTag(response.body, 'FaultReason') ?? xmlTag(response.body, 'FaultCode');

      if (response.status >= 200 && response.status < 300 && status === 'SUCCESS') {
        return { outcome: 'SUCCESS', externalReference: ref };
      }
      if (response.status >= 400 && response.status < 500) {
        return { outcome: 'REFUSAL', reason: fault ?? 'AQUACO_REFUSED' };
      }
      return { outcome: 'ERROR', reason: fault ?? `HTTP_${response.status}` };
    } catch (error) {
      if (error instanceof BillerTimeoutError) {
        return { outcome: 'TIMEOUT', reason: 'AquaCo request timed out' };
      }
      return { outcome: 'ERROR', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async queryStatus(
    context: BillerAdapterContext,
    externalReference: string,
  ): Promise<BillerStatusResult> {
    const envelope = `<StatusRequest><ExternalReference>${escapeXml(externalReference)}</ExternalReference></StatusRequest>`;
    try {
      const response = await this.http.request(`${this.baseUrl()}/soap`, {
        method: 'POST',
        headers: { 'content-type': 'application/xml' },
        body: envelope,
        timeoutMs: context.timeoutMs,
      });
      const status = xmlTag(response.body, 'Status');
      const fault = xmlTag(response.body, 'FaultReason');
      if (response.status >= 200 && response.status < 300 && status === 'SUCCESS') {
        return { outcome: 'SUCCESS', externalReference };
      }
      if (status === 'FAILED' || status === 'REFUSED' || response.status === 404) {
        return { outcome: 'REFUSAL', externalReference, reason: fault ?? 'REFUSED' };
      }
      if (status === 'PENDING') {
        return { outcome: 'PENDING', externalReference };
      }
      return { outcome: 'ERROR', reason: fault ?? `HTTP_${response.status}` };
    } catch (error) {
      if (error instanceof BillerTimeoutError) {
        return { outcome: 'TIMEOUT', reason: 'AquaCo status query timed out' };
      }
      return { outcome: 'ERROR', reason: error instanceof Error ? error.message : String(error) };
    }
  }
}
