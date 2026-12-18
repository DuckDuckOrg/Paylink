import { Injectable } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import {
  FraudCheckPort,
  type FraudDecision,
  type PaymentContext,
} from '../ports/fraud-check-port.port';

interface WalletContextResponse {
  verificationTier: 'BASIC' | 'VERIFIED';
}

interface LimitCheckResponse {
  allowed: boolean;
  code?: string;
  reason?: string;
}

/** Internal S2 + S4 client enforcing per-tier amount and daily allowance limits. */
@Injectable()
export class HttpFraudCheckAdapter extends FraudCheckPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
  ) {
    super();
  }

  async check(context: PaymentContext): Promise<FraudDecision> {
    const urls = this.config.get<Record<string, string>>('serviceUrls');
    if (!urls?.s2 || !urls?.s4) {
      throw new Error('S2_URL or S4_URL is not configured');
    }

    const ctxRes = await this.http.request(
      `${urls.s2.replace(/\/$/, '')}/api/v1/internal/customers/${encodeURIComponent(context.customerId)}/wallet-context`,
      { method: 'GET' },
    );
    if (!ctxRes.ok) {
      throw new Error(`S2 wallet context lookup failed: HTTP ${ctxRes.status}`);
    }
    const walletCtx = (await ctxRes.json()) as WalletContextResponse;

    const limitRes = await this.http.request(
      `${urls.s4.replace(/\/$/, '')}/api/v1/internal/fraud/limit-checks`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          customerId: context.customerId,
          verificationTier: walletCtx.verificationTier,
          amountEgp: context.amountEgp,
          totalEgp: context.amountEgp,
          paymentRef: context.attemptId,
          occurredAt: context.occurredAt.toISOString(),
        }),
      },
    );
    if (!limitRes.ok) {
      throw new Error(`S4 limit check failed: HTTP ${limitRes.status}`);
    }
    const decision = (await limitRes.json()) as LimitCheckResponse;
    return {
      allowed: decision.allowed,
      reasonCode: decision.code,
      reason: decision.reason,
    };
  }
}
