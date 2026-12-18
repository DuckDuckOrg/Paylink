import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { WalletLookupPort } from '../ports/wallet-lookup.port';

/** Internal S2 lookup resolving a customer's primary walletId. */
@Injectable()
export class HttpWalletLookupAdapter extends WalletLookupPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  async walletFor(customerId: string): Promise<string> {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s2;
    if (!base) {
      throw new Error('S2_URL is not configured');
    }
    const response = await this.http.request(
      `${base.replace(/\/$/, '')}/api/v1/internal/customers/${encodeURIComponent(customerId)}/wallet-context`,
      { method: 'GET' },
    );
    if (response.status === 404) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Customer wallet not found.' });
    }
    if (!response.ok) {
      throw new Error(`S2 wallet lookup failed: HTTP ${response.status}`);
    }
    const body = (await response.json()) as { walletId: string };
    return body.walletId;
  }
}
