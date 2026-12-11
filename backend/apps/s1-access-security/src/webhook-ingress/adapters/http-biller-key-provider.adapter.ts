import { Injectable } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { BillerKeyProvider } from '../ports/biller-key-provider.port';

/** Internal read of S5's biller config. The secret is never cached in S1. */
@Injectable()
export class HttpBillerKeyProvider extends BillerKeyProvider {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  async webhookSecret(billerCode: string): Promise<string> {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s5;
    if (!base) {
      throw new Error('S5_URL is not configured');
    }

    const response = await this.http.request(
      `${base}/api/v1/internal/billers/${encodeURIComponent(billerCode)}/webhook-secret`,
      { method: 'GET' },
    );
    if (!response.ok) {
      throw new Error(`S5 webhook secret lookup failed: HTTP ${response.status}`);
    }

    const body = (await response.json()) as { secret?: string };
    if (!body.secret) {
      throw new Error(`biller ${billerCode} has no webhook secret`);
    }
    return body.secret;
  }
}
