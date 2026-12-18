import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PaymentTransactionManager } from './payment-transaction-manager.service';

const SYSTEM_ACTOR_ID = '00000000-0000-4000-8000-000000000000';
const AUDIT_RETENTION_YEARS = 7;

/** Raises a payment that exhausted its automated re-queries to support. */
@Injectable()
export class EscalationService {
  constructor(private readonly txManager: PaymentTransactionManager) {}

  escalate(paymentRef: string, reason: string): Promise<void> {
    const now = new Date();
    const retentionUntil = new Date(now);
    retentionUntil.setFullYear(retentionUntil.getFullYear() + AUDIT_RETENTION_YEARS);
    return this.txManager.run(async (tx) => {
      await tx.appendAudit({
        auditId: randomUUID(),
        actorType: 'SYSTEM',
        actorId: SYSTEM_ACTOR_ID,
        actorLabel: 'system:unknown-resolver',
        action: 'PAYMENT_ESCALATED',
        entityType: 'Payment',
        entityId: paymentRef,
        paymentRef,
        reason: reason.slice(0, 255),
        occurredAt: now,
        retentionUntil,
      });
      await tx.appendOutbox({
        eventType: 'payment.escalated',
        aggregateType: 'Payment',
        aggregateId: paymentRef,
        payload: { paymentRef, reason, state: 'UNKNOWN' },
        occurredAt: now,
      });
    });
  }
}
