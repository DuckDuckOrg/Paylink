import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import { OutboxEventFactory } from '../../apps/s3-payment-orchestration/src/outbox/outbox-event-factory.service';
import { OutboxService } from '../../apps/s3-payment-orchestration/src/outbox/outbox-service.service';
import { PrismaOutboxEventRepository } from '../../apps/s3-payment-orchestration/src/outbox/repositories/outbox-event.repository';
import { OutboxServiceAdapter } from '../../apps/s3-payment-orchestration/src/payments/adapters/outbox-service.adapter';
import { IdempotencyStore } from '../../apps/s3-payment-orchestration/src/payments/idempotency-store.service';
import { PaymentStateMachine } from '../../apps/s3-payment-orchestration/src/payments/payment-state-machine.service';
import { PaymentTransactionManager } from '../../apps/s3-payment-orchestration/src/payments/payment-transaction-manager.service';
import { PrismaAuditRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/audit-record.repository';
import { PrismaIdempotencyRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/idempotency-record.repository';
import { PrismaPaymentRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment.repository';
import { PrismaPaymentStateHistoryRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment-state-history.repository';
import { PrismaPaymentUnitOfWork } from '../../apps/s3-payment-orchestration/src/payments/repositories/prisma-unit-of-work';
import { PaymentAnalyticsProjector } from '../../apps/s3-payment-orchestration/src/payments/payment-analytics.projector';
import { PrismaAgentCommissionRepository } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/agent-commission.repository';
import { PrismaQuoteRepository } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/quote.repository';
import { PrismaFeeRuleRepository } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/fee-rule.repository';

/**
 * S3-1 acceptance on a migrated Postgres:
 *   INTEGRATION_DATABASE_URL=postgresql://... npm run test:integration
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);

const config = { get: () => url } as unknown as ConfigService;
const now = () => new Date();
const unique = () => `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;

describeDb('S3-1 - payment flow on Postgres', () => {
  const build = (prisma: PrismaService) => {
    const quotes = new PrismaQuoteRepository(prisma);
    const payments = new PrismaPaymentRepository(prisma);
    const history = new PrismaPaymentStateHistoryRepository(prisma);
    const idempotencyRows = new PrismaIdempotencyRecordRepository(prisma);
    const idempotency = new IdempotencyStore(idempotencyRows);
    const audit = new PrismaAuditRecordRepository(prisma);
    const outbox = new OutboxServiceAdapter(
      new OutboxService(new PrismaOutboxEventRepository(prisma), new OutboxEventFactory()),
    );
    const unitOfWork = new PrismaPaymentUnitOfWork(prisma);
    const analytics = new PaymentAnalyticsProjector(
      new PrismaAgentCommissionRepository(prisma),
      outbox,
    );
    const transactions = new PaymentTransactionManager(
      unitOfWork,
      payments,
      history,
      quotes,
      new PaymentStateMachine(),
      idempotency,
      audit,
      outbox,
      analytics,
    );
    return { quotes, payments, history, idempotencyRows, idempotency, transactions };
  };

  it('S3-PAY-01 - a quote round-trips with its fee-rule version and expires_at', async () => {
    const prisma = new PrismaService(config);
    const quotes = new PrismaQuoteRepository(prisma);
    const feeRules = new PrismaFeeRuleRepository(prisma);
    const billerId = randomUUID();
    const customerId = randomUUID();
    const serviceId = randomUUID();
    let quoteId: string | undefined;
    let feeRuleId: string | undefined;

    try {
      const rule = await feeRules.create({
        billerId,
        version: 1,
        formulaType: 'FLAT',
        flatAmountEgp: '2.50',
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        createdByStaffId: randomUUID(),
      });
      feeRuleId = rule.feeRuleId;
      const createdAt = now();
      const quote = await quotes.create({
        customerId,
        billerServiceId: serviceId,
        feeRuleId: rule.feeRuleId,
        feeRuleVersion: rule.version,
        amountEgp: '100.00',
        feeEgp: '2.50',
        totalEgp: '102.50',
        currency: 'EGP',
        payloadHash: 'a'.repeat(64),
        createdAt,
        expiresAt: new Date(createdAt.getTime() + 5 * 60 * 1000),
      });
      quoteId = quote.quoteId;

      const read = await quotes.findById(quoteId);
      expect(read).toMatchObject({
        feeRuleVersion: 1,
        amountEgp: expect.anything(),
      });
      expect(read!.amountEgp.toFixed(2)).toBe('100.00');
      expect(read!.feeEgp.toFixed(2)).toBe('2.50');
      expect(read!.expiresAt.getTime() - read!.createdAt.getTime()).toBe(5 * 60 * 1000);
      await expect(quotes.consume(quoteId, now())).resolves.toBe(true);
      await expect(quotes.consume(quoteId, now())).resolves.toBe(false);
    } finally {
      if (quoteId) await prisma.quote.deleteMany({ where: { quoteId } });
      if (feeRuleId) await prisma.feeRule.deleteMany({ where: { feeRuleId } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-03 - the T1 transaction commits payment, history, audit, outbox and idempotency together', async () => {
    const prisma = new PrismaService(config);
    const { quotes, payments, history, idempotencyRows, transactions } = build(prisma);
    const feeRules = new PrismaFeeRuleRepository(prisma);
    const billerId = randomUUID();
    const actorId = randomUUID();
    const paymentRef = `PL-${unique()}`;
    const idempotencyKey = `idem-${unique()}`;
    let quoteId: string | undefined;
    let feeRuleId: string | undefined;

    try {
      const rule = await feeRules.create({
        billerId,
        version: 1,
        formulaType: 'FLAT',
        flatAmountEgp: '2.50',
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        createdByStaffId: randomUUID(),
      });
      feeRuleId = rule.feeRuleId;
      const quote = await quotes.create({
        customerId: actorId,
        billerServiceId: randomUUID(),
        feeRuleId: rule.feeRuleId,
        feeRuleVersion: 1,
        amountEgp: '100.00',
        feeEgp: '2.50',
        totalEgp: '102.50',
        currency: 'EGP',
        payloadHash: 'a'.repeat(64),
        createdAt: now(),
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      });
      quoteId = quote.quoteId;

      const claim = await idempotencyRows.claim({
        actorType: 'CUSTOMER',
        actorId,
        endpoint: 'POST /payments',
        idempotencyKey,
        payloadHash: 'b'.repeat(64),
        status: 'IN_FLIGHT',
        startedAt: now(),
        retentionUntil: new Date('2033-01-01'),
      });

      const payment = await transactions.open({
        quoteId,
        actor: {
          actorId,
          actorType: 'CUSTOMER',
          sessionId: randomUUID(),
          roles: [],
        },
        idempotency: claim.record,
        now: now(),
        payment: {
          paymentRef,
          customerId: actorId,
          walletId: randomUUID(),
          quoteId,
          billerId,
          serviceId: randomUUID(),
          amountEgp: '100.00',
          feeEgp: '2.50',
          totalEgp: '102.50',
          currency: 'EGP',
          state: 'INITIATED',
          stateVersion: 0,
          actorType: 'CUSTOMER',
          actorId,
        },
      });

      expect(payment.state).toBe('INITIATED');
      await expect(payments.findByRef(paymentRef)).resolves.toMatchObject({
        state: 'INITIATED',
        stateVersion: 0,
      });
      await expect(payments.findByQuoteId(quoteId!)).resolves.toMatchObject({ paymentRef });
      await expect(history.findByPayment(paymentRef)).resolves.toHaveLength(1);
      await expect(prisma.auditRecord.count({ where: { paymentRef } })).resolves.toBe(1);
      await expect(prisma.outboxEvent.count({ where: { aggregateId: paymentRef } })).resolves.toBe(
        1,
      );
      await expect(quotes.findById(quoteId!)).resolves.toMatchObject({
        consumedAt: expect.any(Date),
      });
      await expect(
        idempotencyRows.find('CUSTOMER', actorId, 'POST /payments', idempotencyKey),
      ).resolves.toMatchObject({ paymentRef, status: 'IN_FLIGHT' });
    } finally {
      await prisma.paymentStateHistory.deleteMany({ where: { paymentRef } });
      await prisma.idempotencyRecord.deleteMany({ where: { actorId } });
      await prisma.outboxEvent.deleteMany({ where: { aggregateId: paymentRef } });
      await prisma.auditRecord.deleteMany({ where: { paymentRef } });
      await prisma.payment.deleteMany({ where: { paymentRef } });
      if (quoteId) await prisma.quote.deleteMany({ where: { quoteId } });
      if (feeRuleId) await prisma.feeRule.deleteMany({ where: { feeRuleId } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-03 - a forced failure rolls every T1 row back', async () => {
    const prisma = new PrismaService(config);
    const { quotes, payments, history, idempotencyRows, transactions } = build(prisma);
    const feeRules = new PrismaFeeRuleRepository(prisma);
    const billerId = randomUUID();
    const actorId = randomUUID();
    const paymentRef = `PL-${unique()}`;
    const idempotencyKey = `idem-${unique()}`;
    let quoteId: string | undefined;
    let feeRuleId: string | undefined;

    try {
      const rule = await feeRules.create({
        billerId,
        version: 1,
        formulaType: 'FLAT',
        flatAmountEgp: '2.50',
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        createdByStaffId: randomUUID(),
      });
      feeRuleId = rule.feeRuleId;
      const quote = await quotes.create({
        customerId: actorId,
        billerServiceId: randomUUID(),
        feeRuleId: rule.feeRuleId,
        feeRuleVersion: 1,
        amountEgp: '100.00',
        feeEgp: '2.50',
        totalEgp: '102.50',
        currency: 'EGP',
        payloadHash: 'a'.repeat(64),
        createdAt: now(),
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      });
      quoteId = quote.quoteId;

      // A payment with this reference already exists, so the insert inside T1
      // fails after the quote was consumed.
      await payments.create({
        paymentRef,
        customerId: actorId,
        walletId: randomUUID(),
        billerId,
        serviceId: randomUUID(),
        amountEgp: '100.00',
        feeEgp: '2.50',
        totalEgp: '102.50',
        currency: 'EGP',
        state: 'FAILED',
        actorType: 'CUSTOMER',
        actorId,
      });

      const claim = await idempotencyRows.claim({
        actorType: 'CUSTOMER',
        actorId,
        endpoint: 'POST /payments',
        idempotencyKey,
        payloadHash: 'b'.repeat(64),
        status: 'IN_FLIGHT',
        startedAt: now(),
        retentionUntil: new Date('2033-01-01'),
      });

      await expect(
        transactions.open({
          quoteId,
          actor: { actorId, actorType: 'CUSTOMER', sessionId: randomUUID(), roles: [] },
          idempotency: claim.record,
          now: now(),
          payment: {
            paymentRef,
            customerId: actorId,
            walletId: randomUUID(),
            quoteId,
            billerId,
            serviceId: randomUUID(),
            amountEgp: '100.00',
            feeEgp: '2.50',
            totalEgp: '102.50',
            currency: 'EGP',
            state: 'INITIATED',
            stateVersion: 0,
            actorType: 'CUSTOMER',
            actorId,
          },
        }),
      ).rejects.toBeDefined();

      await expect(quotes.findById(quoteId)).resolves.toMatchObject({ consumedAt: null });
      await expect(history.findByPayment(paymentRef)).resolves.toHaveLength(0);
      await expect(prisma.auditRecord.count({ where: { paymentRef } })).resolves.toBe(0);
      await expect(prisma.outboxEvent.count({ where: { aggregateId: paymentRef } })).resolves.toBe(
        0,
      );
      await expect(
        idempotencyRows.find('CUSTOMER', actorId, 'POST /payments', idempotencyKey),
      ).resolves.toMatchObject({ paymentRef: null });
    } finally {
      await prisma.paymentStateHistory.deleteMany({ where: { paymentRef } });
      await prisma.idempotencyRecord.deleteMany({ where: { actorId } });
      await prisma.outboxEvent.deleteMany({ where: { aggregateId: paymentRef } });
      await prisma.auditRecord.deleteMany({ where: { paymentRef } });
      await prisma.payment.deleteMany({ where: { paymentRef } });
      if (quoteId) await prisma.quote.deleteMany({ where: { quoteId } });
      if (feeRuleId) await prisma.feeRule.deleteMany({ where: { feeRuleId } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-03 - idempotency completion stores the response for replay', async () => {
    const prisma = new PrismaService(config);
    const rows = new PrismaIdempotencyRecordRepository(prisma);
    const store = new IdempotencyStore(rows);
    const actorId = randomUUID();
    const key = `idem-${unique()}`;

    try {
      const first = await store.claim({
        actorType: 'CUSTOMER',
        actorId,
        endpoint: 'POST /payments',
        key,
        hash: 'a'.repeat(64),
        now: now(),
        retentionUntil: new Date('2033-01-01'),
      });
      if (first.kind !== 'PROCEED') throw new Error('expected a claim');
      await store.complete(first.record, { status: 201, body: { paymentRef: 'PL-1' } });

      const replay = await store.claim({
        actorType: 'CUSTOMER',
        actorId,
        endpoint: 'POST /payments',
        key,
        hash: 'a'.repeat(64),
        now: now(),
        retentionUntil: new Date('2033-01-01'),
      });
      expect(replay.kind).toBe('REPLAY');
      expect(replay.record.responseSnapshot).toMatchObject({ paymentRef: 'PL-1' });

      await expect(
        store.claim({
          actorType: 'CUSTOMER',
          actorId,
          endpoint: 'POST /payments',
          key,
          hash: 'b'.repeat(64),
          now: now(),
          retentionUntil: new Date('2033-01-01'),
        }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REUSED' }),
      });
    } finally {
      await prisma.idempotencyRecord.deleteMany({ where: { actorId } });
      await prisma.$disconnect();
    }
  });

  it('S3-PAY-03 - the payment CAS rejects a stale state version', async () => {
    const prisma = new PrismaService(config);
    const payments = new PrismaPaymentRepository(prisma);
    const paymentRef = `PL-${unique()}`;
    const actorId = randomUUID();

    try {
      await payments.create({
        paymentRef,
        customerId: actorId,
        walletId: randomUUID(),
        billerId: randomUUID(),
        serviceId: randomUUID(),
        amountEgp: '10.00',
        feeEgp: '0.50',
        totalEgp: '10.50',
        currency: 'EGP',
        state: 'INITIATED',
        actorType: 'CUSTOMER',
        actorId,
      });

      await expect(
        payments.transition(paymentRef, 'INITIATED', 0, { state: 'FUNDSHELD' }),
      ).resolves.toMatchObject({ state: 'FUNDSHELD', stateVersion: 1 });
      await expect(
        payments.transition(paymentRef, 'INITIATED', 0, { state: 'REJECTED' }),
      ).resolves.toBeNull();
      await expect(payments.findByRef(paymentRef)).resolves.toMatchObject({
        state: 'FUNDSHELD',
        stateVersion: 1,
      });
    } finally {
      await prisma.payment.deleteMany({ where: { paymentRef } });
      await prisma.$disconnect();
    }
  });
});
