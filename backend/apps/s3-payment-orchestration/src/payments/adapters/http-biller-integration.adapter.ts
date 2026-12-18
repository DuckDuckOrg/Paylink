import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import {
  BillerIntegrationError,
  BillerIntegrationPort,
  type BillerInquiryResult,
  type BillerPayInput,
  type BillerPaymentResult,
  type FieldValue,
} from '../ports/biller-integration-port.port';

interface S5PayResponse {
  outcome: 'SUCCESS' | 'ACCEPTED' | 'ENQUEUED' | 'REFUSAL' | 'TIMEOUT' | 'ERROR';
  externalReference?: string;
  reason?: string;
}

/** Internal S5 client for biller inquiries, dispatches and status queries. */
@Injectable()
export class HttpBillerIntegrationAdapter extends BillerIntegrationPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  private baseUrl(): string {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s5;
    if (!base) {
      throw new Error('S5_URL is not configured');
    }
    return base.replace(/\/$/, '');
  }

  async inquire(
    billerId: string,
    serviceId: string,
    fields: FieldValue[],
  ): Promise<BillerInquiryResult> {
    let response: Response;
    try {
      response = await this.http.request(
        `${this.baseUrl()}/api/v1/internal/biller-integration/inquiries`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ billerId, serviceId, fields }),
        },
      );
    } catch (error) {
      throw new BillerIntegrationError(
        'TRANSPORT',
        error instanceof Error ? error.message : 'S5 inquiry failed',
      );
    }

    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.status === 422 || response.status === 400 || response.status === 404) {
      throw new UnprocessableEntityException({
        code: typeof body.code === 'string' ? body.code : 'INVALID_FIELD_VALUE',
        message: typeof body.message === 'string' ? body.message : 'Biller inquiry refused.',
      });
    }
    if (response.status === 504) {
      throw new BillerIntegrationError(
        'TIMEOUT',
        typeof body.message === 'string' ? body.message : 'Biller inquiry timed out.',
        'BILLER_TIMEOUT',
      );
    }
    if (!response.ok) {
      throw new BillerIntegrationError(
        'TRANSPORT',
        typeof body.message === 'string' ? body.message : `HTTP ${response.status}`,
        'BILLER_UNAVAILABLE',
      );
    }

    return {
      amountEgp: typeof body.amountEgp === 'string' ? body.amountEgp : undefined,
    };
  }

  async pay(input: BillerPayInput): Promise<BillerPaymentResult> {
    let response: Response;
    try {
      response = await this.http.request(
        `${this.baseUrl()}/api/v1/internal/biller-integration/payments`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(input),
        },
      );
    } catch (error) {
      throw new BillerIntegrationError(
        'TRANSPORT',
        error instanceof Error ? error.message : 'S5 dispatch failed',
      );
    }

    if (!response.ok) {
      throw new BillerIntegrationError('TRANSPORT', `S5 dispatch failed: HTTP ${response.status}`);
    }

    const result = (await response.json()) as S5PayResponse;
    if (result.outcome === 'SUCCESS') {
      return { outcome: 'SUCCESS', reference: result.externalReference };
    }
    if (result.outcome === 'ACCEPTED' || result.outcome === 'ENQUEUED') {
      return { outcome: 'PENDING', reference: result.externalReference };
    }
    if (result.outcome === 'REFUSAL') {
      return { outcome: 'REFUSED', code: 'BILLER_REFUSED', message: result.reason };
    }
    if (result.outcome === 'TIMEOUT') {
      throw new BillerIntegrationError('TIMEOUT', result.reason ?? 'Biller timed out');
    }
    throw new BillerIntegrationError('TRANSPORT', result.reason ?? 'Biller dispatch error');
  }

  async queryStatus(_paymentRef: string): Promise<BillerPaymentResult> {
    // UnknownResolver uses queryStatus only when externalReference is known;
    // keep PENDING so manual support resolution remains authoritative.
    return { outcome: 'PENDING' };
  }
}
