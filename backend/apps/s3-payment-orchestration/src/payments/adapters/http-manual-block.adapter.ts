import { Injectable } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { ManualBlockPort } from '../ports/manual-block.port';

/** Internal S2 read; the block state stays in `s2_account`. */
@Injectable()
export class HttpManualBlockAdapter extends ManualBlockPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  async isBlocked(subjectType: 'CUSTOMER' | 'AGENT', subjectId: string): Promise<boolean> {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s2;
    if (!base) {
      throw new Error('S2_URL is not configured');
    }

    const response = await this.http.request(
      `${base}/api/v1/internal/accounts/${encodeURIComponent(subjectId)}/block-status?subjectType=${subjectType}`,
      { method: 'GET' },
    );
    if (!response.ok) {
      throw new Error(`S2 block status failed: HTTP ${response.status}`);
    }

    const body = (await response.json()) as { blocked?: boolean };
    return body.blocked === true;
  }
}
