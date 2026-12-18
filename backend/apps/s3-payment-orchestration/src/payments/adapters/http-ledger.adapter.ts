import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import {
  CustomerWalletContext,
  HoldStatus,
  LedgerPort,
  PlaceHoldCommand,
  PlaceHoldResult,
  ReleaseHoldCommand,
  ReleaseHoldResult,
  SettleHoldCommand,
  SettleHoldResult,
} from '../ports/ledger-port.port';

@Injectable()
export class HttpLedgerAdapter extends LedgerPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  private base(): string {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s2;
    if (!base) {
      throw new ServiceUnavailableException('S2 ledger service URL is not configured.');
    }
    return base.replace(/\/$/, '');
  }

  private headers(): Record<string, string> {
    const token = this.config.get<string>('internalServiceToken');
    const out: Record<string, string> = { 'content-type': 'application/json' };
    if (token) {
      out['x-internal-service-token'] = token;
    }
    return out;
  }

  async getWalletContext(customerId: string): Promise<CustomerWalletContext | null> {
    const response = await this.http.request(
      `${this.base()}/api/v1/internal/customers/${encodeURIComponent(customerId)}/wallet-context`,
      { method: 'GET', headers: this.headers() },
    );
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(
        `S2 wallet context lookup failed (${response.status}).`,
      );
    }
    return (await response.json()) as CustomerWalletContext;
  }

  async getHoldStatus(paymentRef: string): Promise<HoldStatus | null> {
    const response = await this.http.request(
      `${this.base()}/api/v1/internal/ledger/holds/${encodeURIComponent(paymentRef)}`,
      { method: 'GET', headers: this.headers() },
    );
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(`S2 hold lookup failed (${response.status}).`);
    }
    return (await response.json()) as HoldStatus;
  }

  async placeHold(command: PlaceHoldCommand): Promise<PlaceHoldResult> {
    const response = await this.http.request(`${this.base()}/api/v1/internal/ledger/holds`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(command),
    });
    if (!response.ok) {
      await this.throwMappedError(response, 'S2 hold failed');
    }
    return (await response.json()) as PlaceHoldResult;
  }

  async settleHold(command: SettleHoldCommand): Promise<SettleHoldResult> {
    const { paymentRef, ...body } = command;
    const response = await this.http.request(
      `${this.base()}/api/v1/internal/ledger/holds/${encodeURIComponent(paymentRef)}/settle`,
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) {
      await this.throwMappedError(response, 'S2 settle failed');
    }
    return (await response.json()) as SettleHoldResult;
  }

  async releaseHold(command: ReleaseHoldCommand): Promise<ReleaseHoldResult> {
    const { paymentRef, ...body } = command;
    const response = await this.http.request(
      `${this.base()}/api/v1/internal/ledger/holds/${encodeURIComponent(paymentRef)}/release`,
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) {
      await this.throwMappedError(response, 'S2 release failed');
    }
    return (await response.json()) as ReleaseHoldResult;
  }

  private async throwMappedError(response: Response, fallback: string): Promise<never> {
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.status === 404) {
      throw new NotFoundException(body);
    }
    if (response.status === 409) {
      throw new ConflictException(body);
    }
    if (response.status === 422) {
      throw new UnprocessableEntityException(body);
    }
    throw new ServiceUnavailableException(
      String(body.message ?? `${fallback} (${response.status}).`),
    );
  }
}
