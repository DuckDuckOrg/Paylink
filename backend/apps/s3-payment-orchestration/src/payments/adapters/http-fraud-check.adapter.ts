import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import {
  FraudCheckPort,
  ReleaseAllowanceCommand,
  ReserveAllowanceCommand,
  ReserveAllowanceResult,
} from '../ports/fraud-check-port.port';

@Injectable()
export class HttpFraudCheckAdapter extends FraudCheckPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  private base(): string {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s4;
    if (!base) {
      throw new ServiceUnavailableException('S4 fraud service URL is not configured.');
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

  async reserveAllowance(command: ReserveAllowanceCommand): Promise<ReserveAllowanceResult> {
    const response = await this.http.request(`${this.base()}/api/v1/internal/fraud/limit-checks`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(command),
    });
    if (!response.ok) {
      throw new ServiceUnavailableException(`S4 limit check failed (${response.status}).`);
    }
    return (await response.json()) as ReserveAllowanceResult;
  }

  async releaseAllowance(command: ReleaseAllowanceCommand): Promise<void> {
    const response = await this.http.request(
      `${this.base()}/api/v1/internal/fraud/limit-releases`,
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(command),
      },
    );
    if (!response.ok) {
      throw new ServiceUnavailableException(`S4 limit release failed (${response.status}).`);
    }
  }
}
