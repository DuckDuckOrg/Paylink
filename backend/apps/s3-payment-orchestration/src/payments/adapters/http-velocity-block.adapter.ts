import { Injectable } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { VelocityBlockPort } from '../ports/velocity-block.port';

/** Internal S4 check; S4 owns the counter and the durable block. */
@Injectable()
export class HttpVelocityBlockAdapter extends VelocityBlockPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  async isBlocked(
    subjectType: 'CUSTOMER' | 'AGENT',
    subjectId: string,
    attemptId: string,
  ): Promise<boolean> {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s4;
    if (!base) {
      throw new Error('S4_URL is not configured');
    }

    const response = await this.http.request(`${base}/api/v1/internal/fraud/velocity-checks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subjectType, subjectId, attemptId }),
    });
    if (!response.ok) {
      throw new Error(`S4 velocity check failed: HTTP ${response.status}`);
    }

    const body = (await response.json()) as { allowed?: boolean };
    return body.allowed === false;
  }
}
