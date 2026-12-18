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

@Injectable()
export class TopUpNetAdapter extends BillerAdapter {
  constructor(
    private readonly http: BillerHttpClient,
    private readonly config: ConfigService,
  ) {
    super();
  }

  private baseUrl(): string {
    return (
      this.config.get<string>('TOPUPNET_URL') ??
      process.env.TOPUPNET_URL ??
      'http://127.0.0.1:4103'
    ).replace(/\/$/, '');
  }

  private callbackUrl(): string {
    const gateway = (
      this.config.get<string>('S1_PUBLIC_URL') ??
      process.env.S1_PUBLIC_URL ??
      'http://127.0.0.1:3000'
    ).replace(/\/$/, '');
    return `${gateway}/api/v1/webhooks/topupnet`;
  }

  async inquire(
    context: BillerAdapterContext,
    fields: BillerFieldInput[],
  ): Promise<BillerInquiryResult> {
    const response = await this.http.request(`${this.baseUrl()}/api/inquiries`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ serviceCode: context.serviceCode, fields }),
      timeoutMs: context.timeoutMs,
    });
    const parsed = this.parseJson(response.body);
    if (response.status >= 400 && response.status < 500) {
      throw new UnprocessableEntityException({
        code: 'INVALID_FIELD_VALUE',
        message: String(parsed?.reason ?? 'TopUpNet rejected inquiry.'),
      });
    }
    if (response.status >= 500 || !parsed?.amountEgp) {
      throw new BadGatewayException({
        code: 'BILLER_UNAVAILABLE',
        message: 'TopUpNet inquiry failed.',
      });
    }
    return { amountEgp: Money.from(String(parsed.amountEgp)).amount, currency: 'EGP' };
  }

  async pay(context: BillerAdapterContext, command: BillerPayCommand): Promise<BillerPayResult> {
    try {
      const response = await this.http.request(`${this.baseUrl()}/api/topups`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          paymentRef: command.paymentRef,
          serviceCode: context.serviceCode,
          amountEgp: command.amountEgp,
          fields: command.fields,
          callbackUrl: this.callbackUrl(),
        }),
        timeoutMs: context.timeoutMs,
      });
      const parsed = this.parseJson(response.body);
      if (response.status >= 200 && response.status < 300) {
        if (parsed?.status === 'SUCCESS') {
          return {
            outcome: 'SUCCESS',
            externalReference: parsed.externalReference
              ? String(parsed.externalReference)
              : undefined,
          };
        }
        return {
          outcome: 'ACCEPTED',
          externalReference: parsed?.externalReference
            ? String(parsed.externalReference)
            : command.paymentRef,
        };
      }
      if (response.status >= 400 && response.status < 500) {
        return {
          outcome: 'REFUSAL',
          reason: String(parsed?.reason ?? 'TOPUPNET_REFUSED'),
        };
      }
      return { outcome: 'ERROR', reason: String(parsed?.reason ?? `HTTP_${response.status}`) };
    } catch (error) {
      if (error instanceof BillerTimeoutError) {
        return { outcome: 'TIMEOUT', reason: 'TopUpNet submit timed out' };
      }
      return { outcome: 'ERROR', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async queryStatus(
    context: BillerAdapterContext,
    externalReference: string,
  ): Promise<BillerStatusResult> {
    try {
      const response = await this.http.request(
        `${this.baseUrl()}/api/topups/${encodeURIComponent(externalReference)}`,
        { method: 'GET', timeoutMs: context.timeoutMs },
      );
      const parsed = this.parseJson(response.body);
      if (response.status >= 200 && response.status < 300 && parsed?.status === 'SUCCESS') {
        return { outcome: 'SUCCESS', externalReference };
      }
      if (parsed?.status === 'FAILED' || parsed?.status === 'REFUSED' || response.status === 404) {
        return {
          outcome: 'REFUSAL',
          externalReference,
          reason: String(parsed?.reason ?? 'FAILED'),
        };
      }
      if (parsed?.status === 'PENDING' || parsed?.status === 'ACCEPTED') {
        return { outcome: 'PENDING', externalReference };
      }
      return { outcome: 'ERROR', reason: `HTTP_${response.status}` };
    } catch (error) {
      if (error instanceof BillerTimeoutError) {
        return { outcome: 'TIMEOUT', reason: 'TopUpNet status query timed out' };
      }
      return { outcome: 'ERROR', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  private parseJson(body: string): Record<string, unknown> | null {
    try {
      return body ? (JSON.parse(body) as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
}
