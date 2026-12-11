import { Injectable } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { RefundResumePort, type RefundCredit } from '../ports/refund-resume.port';
import type { RefundIntent } from '../repositories/refund-recovery.repository';

/**
 * Internal S2 call. The refundRequestId doubles as the ledger idempotency key,
 * so a recovery retry after a timeout cannot credit the wallet twice.
 *
 * shortcut: S2's credit endpoint lands with the refund implementation (S3-4);
 * recovery fails closed until then, upgrade when that route exists.
 */
@Injectable()
export class HttpRefundResumeAdapter extends RefundResumePort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  async credit(intent: RefundIntent): Promise<RefundCredit> {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s2;
    if (!base) {
      throw new Error('S2_URL is not configured');
    }

    const response = await this.http.request(
      `${base}/api/v1/internal/refunds/${intent.refundRequestId}/credit`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': intent.refundRequestId,
        },
        body: JSON.stringify({ paymentRef: intent.paymentRef }),
      },
    );

    if (!response.ok) {
      throw new Error(`S2 refund credit failed: HTTP ${response.status}`);
    }

    return (await response.json()) as RefundCredit;
  }
}
