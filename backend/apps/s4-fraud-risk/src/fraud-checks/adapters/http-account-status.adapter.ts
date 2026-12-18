import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { AccountStatusPort } from '../ports/account-status-port.port';

@Injectable()
export class HttpAccountStatusAdapter extends AccountStatusPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  private base(): string {
    const base =
      this.config.get<string>('S2_URL') ??
      process.env.S2_URL ??
      this.config.get<Record<string, string>>('serviceUrls')?.s2;
    if (!base) {
      throw new ServiceUnavailableException('S2 service URL is not configured.');
    }
    return base.replace(/\/$/, '');
  }

  private headers(): Record<string, string> {
    const token = this.config.get<string>('internalServiceToken');
    return {
      'content-type': 'application/json',
      ...(token ? { 'x-internal-service-token': token } : {}),
    };
  }

  async isBlocked(subjectType: 'CUSTOMER' | 'AGENT', subjectId: string): Promise<boolean> {
    const response = await this.http.request(
      `${this.base()}/api/v1/internal/accounts/${encodeURIComponent(subjectId)}/block-status?subjectType=${subjectType}`,
      { method: 'GET', headers: this.headers() },
    );
    if (!response.ok) {
      throw new ServiceUnavailableException(`S2 block status lookup failed (${response.status}).`);
    }
    const body = (await response.json()) as { blocked?: boolean };
    return body.blocked === true;
  }
}
