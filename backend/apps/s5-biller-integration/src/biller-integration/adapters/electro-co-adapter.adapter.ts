import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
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
export class ElectroCoAdapter extends BillerAdapter {
  constructor(
    private readonly http: BillerHttpClient,
    private readonly config: ConfigService,
  ) {
    super();
  }

  private baseUrl(): string {
    return (
      this.config.get<string>('ELECTROCO_URL') ??
      process.env.ELECTROCO_URL ??
      'http://127.0.0.1:4101'
    ).replace(/\/$/, '');
  }

  async inquire(
    context: BillerAdapterContext,
    fields: BillerFieldInput[],
  ): Promise<BillerInquiryResult> {
    if (this.isV2()) {
      return this.inquireV2(context, fields);
    }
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
        message: parsed?.reason ?? 'ElectroCo rejected the inquiry.',
      });
    }
    if (response.status >= 500 || !parsed?.amountEgp) {
      throw new BadGatewayException({
        code: 'BILLER_UNAVAILABLE',
        message: 'ElectroCo inquiry failed.',
      });
    }
    return { amountEgp: Money.from(String(parsed.amountEgp)).amount, currency: 'EGP' };
  }

  async pay(context: BillerAdapterContext, command: BillerPayCommand): Promise<BillerPayResult> {
    if (this.isV2()) {
      return this.payV2(context, command);
    }
    try {
      const response = await this.http.request(`${this.baseUrl()}/api/payments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          paymentRef: command.paymentRef,
          serviceCode: context.serviceCode,
          amountEgp: command.amountEgp,
          fields: command.fields,
        }),
        timeoutMs: context.timeoutMs,
      });
      const parsed = this.parseJson(response.body);
      if (response.status >= 200 && response.status < 300 && parsed?.status === 'SUCCESS') {
        return {
          outcome: 'SUCCESS',
          externalReference: parsed.externalReference
            ? String(parsed.externalReference)
            : undefined,
        };
      }
      if (response.status >= 400 && response.status < 500) {
        return {
          outcome: 'REFUSAL',
          reason: String(parsed?.reason ?? 'BILLER_REFUSED'),
        };
      }
      return {
        outcome: 'ERROR',
        reason: String(parsed?.reason ?? `HTTP_${response.status}`),
      };
    } catch (error) {
      if (error instanceof BillerTimeoutError) {
        return { outcome: 'TIMEOUT', reason: 'ElectroCo request timed out' };
      }
      return { outcome: 'ERROR', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async queryStatus(
    context: BillerAdapterContext,
    externalReference: string,
  ): Promise<BillerStatusResult> {
    if (this.isV2()) {
      return this.queryStatusV2(context, externalReference);
    }
    try {
      const response = await this.http.request(
        `${this.baseUrl()}/api/payments/${encodeURIComponent(externalReference)}`,
        { method: 'GET', timeoutMs: context.timeoutMs },
      );
      const parsed = this.parseJson(response.body);
      if (response.status === 404 || parsed?.status === 'FAILED' || parsed?.status === 'REFUSED') {
        return {
          outcome: 'REFUSAL',
          externalReference,
          reason: String(parsed?.reason ?? 'NOT_FOUND'),
        };
      }
      if (response.status >= 200 && response.status < 300 && parsed?.status === 'SUCCESS') {
        return {
          outcome: 'SUCCESS',
          externalReference: parsed.externalReference
            ? String(parsed.externalReference)
            : externalReference,
        };
      }
      if (parsed?.status === 'PENDING') {
        return { outcome: 'PENDING', externalReference };
      }
      return { outcome: 'ERROR', reason: `HTTP_${response.status}` };
    } catch (error) {
      if (error instanceof BillerTimeoutError) {
        return { outcome: 'TIMEOUT', reason: 'ElectroCo status query timed out' };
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

  // ---------------------------------------------------------------- v2
  // ElectroCo API v2: renamed fields, piasters on the wire, signed requests.
  // Only this adapter knows the encoding; the domain keeps EGP.

  /**
   * Canonical field name -> ElectroCo v2 wire name. Unknown names pass through:
   * the catalog can add a field before this map is updated, and a wrong guess
   * is worse than the original name. Update when ElectroCo publishes the list.
   */
  private static readonly V2_FIELD_NAMES: Record<string, string> = {
    meterNumber: 'meter_no',
    meter: 'meter_no',
    accountNumber: 'account_id',
    account: 'account_id',
    customerName: 'customer_name',
    phoneNumber: 'phone_no',
    phone: 'phone_no',
  };

  private isV2(): boolean {
    return (
      (this.config.get<string>('ELECTROCO_API_VERSION') ??
        process.env.ELECTROCO_API_VERSION ??
        'v1') === 'v2'
    );
  }

  private toV2Fields(fields: BillerFieldInput[]): Array<Record<string, string>> {
    return fields.map((field) => ({
      [ElectroCoAdapter.V2_FIELD_NAMES[field.fieldName] ?? field.fieldName]: field.value,
    }));
  }

  /** EGP string -> integer piasters with string math; never a float rounding. */
  private toPiasters(egp: string): number {
    const [whole, fraction] = Money.from(egp).amount.split('.');
    const minor = BigInt(whole!) * 100n + BigInt(fraction!);
    if (minor > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new UnprocessableEntityException({
        code: 'INVALID_AMOUNT',
        message: 'ElectroCo v2 amount is too large.',
      });
    }
    return Number(minor);
  }

  private fromPiasters(piasters: unknown): string {
    const text =
      typeof piasters === 'number' && Number.isSafeInteger(piasters)
        ? String(piasters)
        : typeof piasters === 'string'
          ? piasters
          : '';
    if (!/^\d+$/.test(text)) {
      throw new BadGatewayException({
        code: 'BILLER_UNAVAILABLE',
        message: 'ElectroCo v2 returned an invalid amount.',
      });
    }
    const minor = BigInt(text);
    return Money.from(`${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`).amount;
  }

  private signingSecret(): string {
    const secret =
      this.config.get<string>('ELECTROCO_SIGNING_SECRET') ??
      process.env.ELECTROCO_SIGNING_SECRET ??
      '';
    if (!secret) {
      throw new ServiceUnavailableException({
        code: 'ELECTROCO_SIGNING_SECRET_MISSING',
        message: 'ElectroCo v2 signing secret is not configured.',
      });
    }
    return secret;
  }

  private signedHeaders(body: string): Record<string, string> {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', this.signingSecret())
      .update(`${timestamp}.${body}`)
      .digest('hex');
    return {
      'content-type': 'application/json',
      'x-electro-timestamp': timestamp,
      'x-electro-signature': `sha256=${signature}`,
    };
  }

  /**
   * Constant-time check for an ElectroCo-signed payload. Outgoing requests only
   * sign; this is the counterpart for any inbound signed body (callback or
   * re-query) and is kept in the adapter because v2 owns the format.
   */
  verifyV2Signature(body: string, timestamp: string, signature: string): boolean {
    const expected = createHmac('sha256', this.signingSecret())
      .update(`${timestamp}.${body}`)
      .digest();
    const receivedHex = signature.replace(/^sha256=/i, '');
    if (!/^[0-9a-f]+$/i.test(receivedHex) || receivedHex.length % 2 !== 0) {
      return false;
    }
    const received = Buffer.from(receivedHex, 'hex');
    // timingSafeEqual throws on different lengths, so compare the length first.
    return received.length === expected.length && timingSafeEqual(received, expected);
  }

  private async inquireV2(
    context: BillerAdapterContext,
    fields: BillerFieldInput[],
  ): Promise<BillerInquiryResult> {
    const body = JSON.stringify({
      service: context.serviceCode,
      billFields: this.toV2Fields(fields),
    });
    const response = await this.http.request(`${this.baseUrl()}/api/v2/inquiries`, {
      method: 'POST',
      headers: this.signedHeaders(body),
      body,
      timeoutMs: context.timeoutMs,
    });
    const parsed = this.parseJson(response.body);
    if (response.status >= 400 && response.status < 500) {
      throw new UnprocessableEntityException({
        code: 'INVALID_FIELD_VALUE',
        message: String(parsed?.errorMessage ?? 'ElectroCo v2 rejected the inquiry.'),
      });
    }
    if (response.status >= 500 || parsed?.amountPiasters === undefined) {
      throw new BadGatewayException({
        code: 'BILLER_UNAVAILABLE',
        message: 'ElectroCo v2 inquiry failed.',
      });
    }
    return { amountEgp: this.fromPiasters(parsed.amountPiasters), currency: 'EGP' };
  }

  private async payV2(
    context: BillerAdapterContext,
    command: BillerPayCommand,
  ): Promise<BillerPayResult> {
    const body = JSON.stringify({
      paymentReference: command.paymentRef,
      service: context.serviceCode,
      amountPiasters: this.toPiasters(command.amountEgp),
      billFields: this.toV2Fields(command.fields),
    });
    try {
      const response = await this.http.request(`${this.baseUrl()}/api/v2/payments`, {
        method: 'POST',
        headers: this.signedHeaders(body),
        body,
        timeoutMs: context.timeoutMs,
      });
      const parsed = this.parseJson(response.body);
      if (response.status >= 200 && response.status < 300 && parsed?.result === 'CAPTURED') {
        return {
          outcome: 'SUCCESS',
          externalReference: parsed.electroReference ? String(parsed.electroReference) : undefined,
        };
      }
      if (response.status >= 400 && response.status < 500) {
        return {
          outcome: 'REFUSAL',
          reason: String(parsed?.errorCode ?? 'ELECTROCO_REFUSED'),
        };
      }
      return { outcome: 'ERROR', reason: String(parsed?.errorCode ?? `HTTP_${response.status}`) };
    } catch (error) {
      if (error instanceof BillerTimeoutError) {
        return { outcome: 'TIMEOUT', reason: 'ElectroCo v2 request timed out' };
      }
      return { outcome: 'ERROR', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  private async queryStatusV2(
    context: BillerAdapterContext,
    externalReference: string,
  ): Promise<BillerStatusResult> {
    const body = '';
    try {
      const response = await this.http.request(
        `${this.baseUrl()}/api/v2/payments/${encodeURIComponent(externalReference)}`,
        { method: 'GET', headers: this.signedHeaders(body), timeoutMs: context.timeoutMs },
      );
      const parsed = this.parseJson(response.body);
      if (parsed?.result === 'CAPTURED') {
        return { outcome: 'SUCCESS', externalReference };
      }
      if (parsed?.result === 'DECLINED' || response.status === 404) {
        return {
          outcome: 'REFUSAL',
          externalReference,
          reason: String(parsed?.errorCode ?? 'DECLINED'),
        };
      }
      if (parsed?.result === 'PENDING') {
        return { outcome: 'PENDING', externalReference };
      }
      return { outcome: 'ERROR', reason: `HTTP_${response.status}` };
    } catch (error) {
      if (error instanceof BillerTimeoutError) {
        return { outcome: 'TIMEOUT', reason: 'ElectroCo v2 status query timed out' };
      }
      return { outcome: 'ERROR', reason: error instanceof Error ? error.message : String(error) };
    }
  }
}
