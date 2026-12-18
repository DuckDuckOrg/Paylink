import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { Payment } from '@prisma/client';
import { AgentCommissionRepository } from '../fees-commissions/repositories/agent-commission.repository';
import {
  PAYMENT_ANALYTICS_AGGREGATE_TYPE,
  PAYMENT_ANALYTICS_EVENT_TYPE,
  analyticsSnapshot,
  contributesAnalytics,
} from './domain/payment-analytics-snapshot';
import type { PaymentEvent } from './domain/payment-event';
import { OutboxPort } from './ports/outbox-port.port';
import type { PaymentTransaction } from './unit-of-work.port';

/**
 * Writes one PaymentAnalytics snapshot per contributing payment transition,
 * in the same local transaction as the payment state change. It never reads
 * another service's tables: the payload is built from the payment and the
 * commission rows S3 itself accrued.
 */
@Injectable()
export class PaymentAnalyticsProjector {
  constructor(
    private readonly commissions: AgentCommissionRepository,
    private readonly outbox: OutboxPort,
  ) {}

  async record(
    event: PaymentEvent,
    payment: Payment,
    transaction: PaymentTransaction,
    now: Date,
  ): Promise<void> {
    if (!contributesAnalytics(event)) {
      return;
    }

    // The commission was accrued earlier in this same transaction, so the
    // read must use its client to see the uncommitted row.
    const commission =
      payment.state === 'COMPLETED' && payment.agentId
        ? await this.accruedCommission(payment.paymentRef, transaction)
        : Money.zero;
    const snapshot = analyticsSnapshot(payment, commission.amount);
    if (!snapshot) {
      return;
    }

    await this.outbox.append(
      {
        eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
        aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
        aggregateId: payment.paymentRef,
        payload: { ...snapshot },
        occurredAt: now,
      },
      transaction,
    );
  }

  private async accruedCommission(
    paymentRef: string,
    transaction: PaymentTransaction,
  ): Promise<Money> {
    const rows = (await this.commissions.findByPayment(paymentRef, transaction)).filter(
      (row) => row.status === 'ACCRUED',
    );
    return rows.reduce((sum, row) => sum.add(Money.from(row.amountEgp.toFixed(2))), Money.zero);
  }
}
