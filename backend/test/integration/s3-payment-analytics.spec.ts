import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import { OutboxEventFactory } from '../../apps/s3-payment-orchestration/src/outbox/outbox-event-factory.service';
import { OutboxService } from '../../apps/s3-payment-orchestration/src/outbox/outbox-service.service';
import { PrismaOutboxEventRepository } from '../../apps/s3-payment-orchestration/src/outbox/repositories/outbox-event.repository';
import { OutboxServiceAdapter } from '../../apps/s3-payment-orchestration/src/payments/adapters/outbox-service.adapter';
import { IdempotencyStore } from '../../apps/s3-payment-orchestration/src/payments/idempotency-store.service';
import { PAYMENT_ANALYTICS_EVENT_TYPE } from '../../apps/s3-payment-orchestration/src/payments/domain/payment-analytics-snapshot';
import { PaymentAnalyticsProjector } from '../../apps/s3-payment-orchestration/src/payments/payment-analytics.projector';
import { PaymentStateMachine } from '../../apps/s3-payment-orchestration/src/payments/payment-state-machine.service';
import { PaymentTransactionManager } from '../../apps/s3-payment-orchestration/src/payments/payment-transaction-manager.service';
import {
  OutboxPort,
  type OutboxAppendInput,
} from '../../apps/s3-payment-orchestration/src/payments/ports/outbox-port.port';
import { PrismaAuditRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/audit-record.repository';
import { PrismaIdempotencyRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/idempotency-record.repository';
import { PrismaPaymentRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment.repository';
import { PrismaPaymentStateHistoryRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment-state-history.repository';
import { PrismaPaymentUnitOfWork } from '../../apps/s3-payment-orchestration/src/payments/repositories/prisma-unit-of-work';
import type { PaymentTransaction } from '../../apps/s3-payment-orchestration/src/payments/unit-of-work.port';
import { PrismaAgentCommissionRepository } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/agent-commission.repository';
import { PrismaQuoteRepository } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/quote.repository';

/**
 * Runs only against a real Postgres with S3's migrations applied:
 *   INTEGRATION_DATABASE_URL=postgresql://... npm run test:integration -- --testPathPattern s3-payment-analytics
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);

const config = { get: () => url } as unknown as ConfigService;

/** Fails only the analytics append, after the payment event was already written. */
class FailingAnalyticsOutbox extends OutboxPort {
  constructor(private readonly inner: OutboxPort) {
    super();
  }

  async append(input: OutboxAppendInput, transaction?: PaymentTransaction): Promise<void> {
    if (input.eventType === PAYMENT_ANALYTICS_EVENT_TYPE) {
      throw new Error('analytics outbox unavailable');
    }
    await this.inner.append(input, transaction);
  }
}

describeDb('#74 - PaymentAnalytics outbox on Postgres', () => {
  const refs: string[] = [];
  const now = new Date('2026-12-17T12:00:00Z');

  function build(prisma: PrismaService, wrap?: (outbox: OutboxPort) => OutboxPort) {
    const payments = new PrismaPaymentRepository(prisma);
    const history = new PrismaPaymentStateHistoryRepository(prisma);
    const commissions = new PrismaAgentCommissionRepository(prisma);
    const adapter = new OutboxServiceAdapter(
      new OutboxService(new PrismaOutboxEventRepository(prisma), new OutboxEventFactory()),
    );
    const outbox = wrap ? wrap(adapter) : adapter;
    const transactions = new PaymentTransactionManager(
      new PrismaPaymentUnitOfWork(prisma),
      payments,
      history,
      new PrismaQuoteRepository(prisma),
      new PaymentStateMachine(),
      new IdempotencyStore(new PrismaIdempotencyRecordRepository(prisma)),
      new PrismaAuditRecordRepository(prisma),
      outbox,
      new PaymentAnalyticsProjector(commissions, outbox),
    );
    return { payments, history, commissions, outbox, transactions };
  }

  async function seedPayment(prisma: PrismaService, agentId: string | null) {
    const paymentRef = `PL-IT-${randomUUID().slice(0, 8)}`;
    refs.push(paymentRef);
    return prisma.payment.create({
      data: {
        paymentRef,
        customerId: randomUUID(),
        agentId,
        walletId: randomUUID(),
        billerId: randomUUID(),
        serviceId: randomUUID(),
        amountEgp: '250.00',
        feeEgp: '2.50',
        totalEgp: '252.50',
        currency: 'EGP',
        state: 'SENTTOBILLER',
        stateVersion: 2,
        actorType: 'CUSTOMER',
        actorId: randomUUID(),
      },
    });
  }

  function transition(
    transactions: PaymentTransactionManager,
    commissions: PrismaAgentCommissionRepository,
    payment: Awaited<ReturnType<typeof seedPayment>>,
  ) {
    return transactions.transition({
      payment,
      event: 'SUCCESS_CONFIRMED',
      actor: {
        actorId: randomUUID(),
        actorType: 'SYSTEM',
        sessionId: randomUUID(),
        roles: [],
      },
      auditAction: 'PAYMENT_COMPLETED',
      outboxEventType: 'payment.completed',
      outboxPayload: { paymentRef: payment.paymentRef },
      now,
      data: { completedAt: now, refundDeadline: new Date('2027-01-16T12:00:00Z') },
      withinTransaction: async (transaction, updated) => {
        if (!updated.agentId) return;
        await commissions.create(
          {
            paymentRef: updated.paymentRef,
            agentId: updated.agentId,
            baseFeeEgp: '2.50',
            rateBps: 4000,
            amountEgp: '1.00',
            status: 'ACCRUED',
            accruedAt: now,
          },
          transaction,
        );
      },
    });
  }

  afterEach(async () => {
    if (!url) return;
    const prisma = new PrismaService(config);
    try {
      for (const paymentRef of refs.splice(0)) {
        await prisma.paymentStateHistory.deleteMany({ where: { paymentRef } });
        await prisma.agentCommission.deleteMany({ where: { paymentRef } });
        await prisma.outboxEvent.deleteMany({ where: { aggregateId: paymentRef } });
        await prisma.auditRecord.deleteMany({ where: { paymentRef } });
        await prisma.payment.deleteMany({ where: { paymentRef } });
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  it('#74 - the analytics outbox row commits with the payment transition', async () => {
    const prisma = new PrismaService(config);
    try {
      const { commissions, transactions } = build(prisma);
      const agentId = randomUUID();
      const payment = await seedPayment(prisma, agentId);

      const updated = await transition(transactions, commissions, payment);

      expect(updated).toMatchObject({ state: 'COMPLETED', stateVersion: 3 });
      const rows = await prisma.outboxEvent.findMany({
        where: { aggregateId: payment.paymentRef },
        orderBy: { sequenceNo: 'asc' },
      });
      expect(rows.map((row) => row.eventType)).toEqual([
        'payment.completed',
        'payment.analytics.recorded',
      ]);
      expect(rows[1].aggregateType).toBe('PaymentAnalytics');
      expect(rows[1].occurredAt).toEqual(now);
      expect(rows[1].payload).toMatchObject({
        billerId: payment.billerId,
        state: 'COMPLETED',
        paymentCount: 1,
        paymentAmountEgp: '250.00',
        feeEgp: '2.50',
        commissionEgp: '1.00',
      });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('#74 - a forced analytics failure rolls the payment state back too', async () => {
    const prisma = new PrismaService(config);
    try {
      const { commissions, transactions } = build(
        prisma,
        (outbox) => new FailingAnalyticsOutbox(outbox),
      );
      const payment = await seedPayment(prisma, randomUUID());

      await expect(transition(transactions, commissions, payment)).rejects.toThrow(
        'analytics outbox unavailable',
      );

      await expect(
        prisma.payment.findUnique({ where: { paymentRef: payment.paymentRef } }),
      ).resolves.toMatchObject({ state: 'SENTTOBILLER', stateVersion: 2 });
      await expect(
        prisma.outboxEvent.count({ where: { aggregateId: payment.paymentRef } }),
      ).resolves.toBe(0);
      await expect(
        prisma.agentCommission.count({ where: { paymentRef: payment.paymentRef } }),
      ).resolves.toBe(0);
    } finally {
      await prisma.$disconnect();
    }
  });
});
