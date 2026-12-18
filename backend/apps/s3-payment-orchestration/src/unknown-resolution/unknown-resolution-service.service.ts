import { Injectable } from '@nestjs/common';
import type { Payment, PaymentRetry } from '@prisma/client';
import { EscalationService } from '../payments/escalation-service.service';
import { PaymentsService } from '../payments/payments.service';
import { BillerIntegrationPort } from '../payments/ports/biller-integration-port.port';
import { PaymentRetryRepository } from '../payments/repositories/payment-retry.repository';
import { RetryPolicy } from '../payments/retry-policy.service';

const SUPPORT_ACTOR_ID = '00000000-0000-4000-8000-000000000000';

export type RequeryOutcome = 'RESOLVED' | 'PENDING' | 'ESCALATED' | 'SKIPPED';

/**
 * Re-queries a biller for an UNKNOWN payment. The ledger decides the money
 * outcome: a SUCCESS settles the active hold, a REFUSAL releases it, and a
 * pending answer advances the bounded retry schedule.
 */
@Injectable()
export class UnknownResolutionService {
  constructor(
    private readonly payments: PaymentsService,
    private readonly retries: PaymentRetryRepository,
    private readonly integration: BillerIntegrationPort,
    private readonly policy: RetryPolicy,
    private readonly escalation: EscalationService,
  ) {}

  async requery(payment: Payment, retry: PaymentRetry, now = new Date()): Promise<RequeryOutcome> {
    if (payment.state !== 'UNKNOWN') {
      return 'SKIPPED';
    }
    const status = await this.integration.queryStatus({
      paymentRef: payment.paymentRef,
      billerId: payment.billerId,
      serviceId: payment.serviceId,
      externalReference: payment.paymentRef,
    });

    if (status.outcome === 'SUCCESS') {
      await this.payments.resolveUnknownPayment(
        payment.paymentRef,
        { outcome: 'COMPLETED', evidence: status.reason ?? 'Biller confirmed success.' },
        { actorId: SUPPORT_ACTOR_ID, actorType: 'STAFF', roles: ['SUPPORT'] },
      );
      await this.retries.save({ ...retry, status: 'DONE', lastResult: 'SUCCESS' });
      return 'RESOLVED';
    }
    if (status.outcome === 'REFUSAL') {
      await this.payments.resolveUnknownPayment(
        payment.paymentRef,
        { outcome: 'FAILED', evidence: status.reason ?? 'Biller confirmed failure.' },
        { actorId: SUPPORT_ACTOR_ID, actorType: 'STAFF', roles: ['SUPPORT'] },
      );
      await this.retries.save({ ...retry, status: 'DONE', lastResult: 'REFUSAL' });
      return 'RESOLVED';
    }

    const nextAttempt = retry.attemptNo + 1;
    const nextDueAt = this.policy.nextDueAt(nextAttempt, now);
    if (!nextDueAt) {
      await this.escalation.escalate(
        payment.paymentRef,
        `Re-query attempts exhausted (last: ${status.outcome}).`,
      );
      await this.retries.save({ ...retry, status: 'EXHAUSTED', lastResult: 'ESCALATED' });
      return 'ESCALATED';
    }
    await this.retries.save({
      ...retry,
      attemptNo: nextAttempt,
      nextDueAt,
      lastResult: status.outcome,
    });
    return 'PENDING';
  }
}
