import { Injectable } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import {
  BillerIntakeEnvelope,
  BillerIntakePort,
  BillerIntakeResult,
} from '../ports/biller-intake.port';

/** Internal call to S5. A non-2xx fails the request so the provider retries. */
@Injectable()
export class HttpBillerIntakeAdapter extends BillerIntakePort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  async intake(billerCode: string, envelope: BillerIntakeEnvelope): Promise<BillerIntakeResult> {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s5;
    if (!base) {
      throw new Error('S5_URL is not configured');
    }

    const response = await this.http.request(
      `${base}/api/v1/internal/billers/${encodeURIComponent(billerCode)}/callbacks`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(envelope),
      },
    );
    if (!response.ok) {
      throw new Error(`S5 callback intake failed: HTTP ${response.status}`);
    }

    const body = (await response.json()) as { duplicate?: boolean };
    return { duplicate: body.duplicate === true };
  }
}
