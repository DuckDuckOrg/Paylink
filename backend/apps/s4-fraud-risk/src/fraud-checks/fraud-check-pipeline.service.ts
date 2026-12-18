import { Injectable } from '@nestjs/common';
import { AmountTierLimitFilter } from './amount-tier-limit-filter.service';
import { BlockedAccountFilter } from './blocked-account-filter.service';
import { FraudDecision, PaymentFraudContext } from './domain/fraud-check';
import { FraudFilter } from './fraud-filter.service';
import { AuditPort } from './ports/audit-port.port';
import { VelocityFilter } from './velocity-filter.service';

const SYSTEM_ACTOR_ID = '00000000-0000-4000-8000-000000000000';
const AUDIT_RETENTION_YEARS = 7;

@Injectable()
export class FraudCheckPipeline {
  private readonly filters: FraudFilter[];

  constructor(
    blocked: BlockedAccountFilter,
    limits: AmountTierLimitFilter,
    velocity: VelocityFilter,
    private readonly audit: AuditPort,
  ) {
    this.filters = [blocked, limits, velocity].sort((a, b) => a.order() - b.order());
  }

  async check(context: PaymentFraudContext): Promise<FraudDecision> {
    for (const filter of this.filters) {
      const result = await filter.apply(context);
      if (!result.allowed) {
        const now = new Date();
        const retentionUntil = new Date(now);
        retentionUntil.setFullYear(retentionUntil.getFullYear() + AUDIT_RETENTION_YEARS);
        await this.audit.record({
          actorType: 'SYSTEM',
          actorId: SYSTEM_ACTOR_ID,
          actorLabel: 'system:fraud-pipeline',
          action: 'FRAUD_CHECK_REJECTED',
          entityType: 'Payment',
          entityId: context.paymentRef,
          paymentRef: context.paymentRef,
          reason: `${result.code ?? 'REJECTED'}: ${result.reason ?? ''}`.slice(0, 255),
          occurredAt: now,
          retentionUntil,
        });
        return result;
      }
    }
    return { allowed: true };
  }
}
