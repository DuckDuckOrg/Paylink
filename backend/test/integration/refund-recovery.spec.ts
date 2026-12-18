import { randomUUID } from 'node:crypto';
import { jest } from '@jest/globals';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import { OutboxEventFactory } from '../../apps/s3-payment-orchestration/src/outbox/outbox-event-factory.service';
import { OutboxService } from '../../apps/s3-payment-orchestration/src/outbox/outbox-service.service';
import { PrismaOutboxEventRepository } from '../../apps/s3-payment-orchestration/src/outbox/repositories/outbox-event.repository';
import { OutboxServiceAdapter } from '../../apps/s3-payment-orchestration/src/payments/adapters/outbox-service.adapter';
import { IdempotencyStore } from '../../apps/s3-payment-orchestration/src/payments/idempotency-store.service';
import { PaymentStateMachine } from '../../apps/s3-payment-orchestration/src/payments/payment-state-machine.service';
import { PaymentTransactionManager } from '../../apps/s3-payment-orchestration/src/payments/payment-transaction-manager.service';
import type { RefundCredit } from '../../apps/s3-payment-orchestration/src/payments/ports/refund-resume.port';
import { RefundResumePort } from '../../apps/s3-payment-orchestration/src/payments/ports/refund-resume.port';
import { RefundCompletionService } from '../../apps/s3-payment-orchestration/src/payments/refund-completion.service';
import { PrismaAuditRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/audit-record.repository';
import { PrismaIdempotencyRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/idempotency-record.repository';
import { PrismaPaymentRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment.repository';
import { PrismaPaymentStateHistoryRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment-state-history.repository';
import { PrismaPaymentUnitOfWork } from '../../apps/s3-payment-orchestration/src/payments/repositories/prisma-unit-of-work';
import { PrismaRefundRecordRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-record.repository';
import { PrismaRefundRecoveryRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-recovery.repository';
import { PrismaRefundRequestRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-request.repository';
import { PrismaQuoteRepository } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/quote.repository';
import { PrismaAgentCommissionRepository } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/agent-commission.repository';
import { PaymentAnalyticsProjector } from '../../apps/s3-payment-orchestration/src/payments/payment-analytics.projector';
import type { RefundIntent } from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-recovery.repository';
import {
  REFUND_RECOVERY_AFTER_MS,
  RefundRecoveryWorker,
} from '../../apps/s3-payment-orchestration/src/payments/workers/refund-recovery.worker';

/**
 * Runs only against a real Postgres with S3's migrations applied:
 *   INTEGRATION_DATABASE_URL=postgresql://... npm test -- --testPathPattern integration
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);

const config = { get: () => url } as unknown as ConfigService;
const PREFIX = 'PL-IT-RCV-';
const now = new Date('2026-12-10T12:00:00Z');
const requestedBefore = new Date(now.getTime() - REFUND_RECOVERY_AFTER_MS);
const stale = new Date(requestedBefore.getTime() - 1);
const deadline = new Date('2027-01-10T12:00:00Z');
const staffId = '00000000-0000-4000-8000-000000000090';
const customerId = '00000000-0000-4000-8000-000000000010';

class FixedResume extends RefundResumePort {
  readonly credited: string[] = [];

  async credit(intent: RefundIntent): Promise<RefundCredit> {
    this.credited.push(intent.refundRequestId);
    return { ledgerTransactionId: randomUUID() };
  }
}

describeDb('S3-REF-02 - refund recovery on Postgres', () => {
  let prisma: PrismaService;
  let recovery: PrismaRefundRecoveryRepository;
  let completion: RefundCompletionService;
  let sequence = 0;

  const nextRef = () => `${PREFIX}${String(++sequence).padStart(4, '0')}`;

  async function clean() {
    const payments = await prisma.payment.findMany({
      where: { paymentRef: { startsWith: PREFIX } },
      select: { paymentRef: true },
    });
    const refs = payments.map((row) => row.paymentRef);
    if (refs.length === 0) return;
    const requests = await prisma.refundRequest.findMany({
      where: { paymentRef: { in: refs } },
      select: { refundRequestId: true },
    });
    const requestIds = requests.map((row) => row.refundRequestId);
    await prisma.outboxEvent.deleteMany({
      where: {
        OR: [
          { aggregateType: 'Payment', aggregateId: { in: refs } },
          { aggregateType: 'RefundRequest', aggregateId: { in: requestIds } },
        ],
      },
    });
    await prisma.refundRecord.deleteMany({ where: { paymentRef: { in: refs } } });
    await prisma.refundRequest.deleteMany({ where: { paymentRef: { in: refs } } });
    await prisma.idempotencyRecord.deleteMany({ where: { paymentRef: { in: refs } } });
    await prisma.paymentStateHistory.deleteMany({ where: { paymentRef: { in: refs } } });
    await prisma.payment.deleteMany({ where: { paymentRef: { in: refs } } });
  }

  async function createPayment(
    paymentRef: string,
    state: 'COMPLETED' | 'REFUNDREQUESTED' = 'COMPLETED',
  ) {
    return prisma.payment.create({
      data: {
        paymentRef,
        customerId,
        walletId: '00000000-0000-4000-8000-000000000011',
        billerId: '00000000-0000-4000-8000-000000000012',
        serviceId: '00000000-0000-4000-8000-000000000013',
        amountEgp: '100.00',
        feeEgp: '2.50',
        totalEgp: '102.50',
        currency: 'EGP',
        state,
        stateVersion: state === 'COMPLETED' ? 3 : 4,
        actorType: 'CUSTOMER',
        actorId: customerId,
        completedAt: now,
        refundDeadline: deadline,
      },
    });
  }

  async function createIntent(options: {
    paymentRef: string;
    requestedAt: Date;
    attempts?: number;
    approvalId?: string | null;
    nextAttemptAt?: Date | null;
  }) {
    return prisma.refundRequest.create({
      data: {
        paymentRef: options.paymentRef,
        refundDeadline: deadline,
        priorState: 'COMPLETED',
        reason: 'integration',
        status: 'REQUESTED',
        approvalId: options.approvalId ?? null,
        approvedByStaffId: options.approvalId ? staffId : null,
        requestedAt: options.requestedAt,
        attempts: options.attempts ?? 0,
        nextAttemptAt: options.nextAttemptAt ?? null,
      },
    });
  }

  beforeAll(() => {
    prisma = new PrismaService(config);
    recovery = new PrismaRefundRecoveryRepository(prisma);
    const payments = new PrismaPaymentRepository(prisma);
    const history = new PrismaPaymentStateHistoryRepository(prisma);
    const idempotencyRows = new PrismaIdempotencyRecordRepository(prisma);
    const idempotency = new IdempotencyStore(idempotencyRows);
    const audit = new PrismaAuditRecordRepository(prisma);
    const outbox = new OutboxServiceAdapter(
      new OutboxService(new PrismaOutboxEventRepository(prisma), new OutboxEventFactory()),
    );
    const unitOfWork = new PrismaPaymentUnitOfWork(prisma);
    const commissions = new PrismaAgentCommissionRepository(prisma);
    const analytics = new PaymentAnalyticsProjector(commissions, outbox);
    const transactions = new PaymentTransactionManager(
      unitOfWork,
      payments,
      history,
      new PrismaQuoteRepository(prisma),
      new PaymentStateMachine(),
      idempotency,
      audit,
      outbox,
      analytics,
    );
    completion = new RefundCompletionService(
      transactions,
      payments,
      new PrismaRefundRequestRepository(prisma),
      new PrismaRefundRecordRepository(prisma),
      commissions,
      idempotency,
      outbox,
    );
  });

  beforeEach(clean);

  afterAll(async () => {
    await clean();
    await prisma.$disconnect();
  });

  it('S3-REF-02 - selects only stale, under-cap, approved intents due for a retry', async () => {
    const dueRef = nextRef();
    const unapprovedRef = nextRef();
    const freshRef = nextRef();
    const cappedRef = nextRef();
    const deferredRef = nextRef();
    for (const ref of [dueRef, unapprovedRef, freshRef, cappedRef, deferredRef]) {
      await createPayment(ref);
    }
    const due = await createIntent({
      paymentRef: dueRef,
      requestedAt: stale,
      approvalId: randomUUID(),
    });
    await createIntent({ paymentRef: unapprovedRef, requestedAt: stale });
    await createIntent({ paymentRef: freshRef, requestedAt: now, approvalId: randomUUID() });
    await createIntent({
      paymentRef: cappedRef,
      requestedAt: stale,
      attempts: 5,
      approvalId: randomUUID(),
    });
    await createIntent({
      paymentRef: deferredRef,
      requestedAt: stale,
      approvalId: randomUUID(),
      nextAttemptAt: new Date(now.getTime() + 60_000),
    });

    const found = await recovery.findRecoverable(now, requestedBefore, 5, 50);

    expect(found.map((row) => row.refundRequestId)).toEqual([due.refundRequestId]);
    expect(found[0]).toEqual({
      refundRequestId: due.refundRequestId,
      paymentRef: dueRef,
      attempts: 0,
    });
  });

  it('S3-REF-02 - recovers a committed credit into T17 once', async () => {
    const paymentRef = nextRef();
    await createPayment(paymentRef, 'REFUNDREQUESTED');
    const idempotency = await prisma.idempotencyRecord.create({
      data: {
        actorType: 'STAFF',
        actorId: staffId,
        endpoint: 'POST /refunds/{refundRequestId}/approve',
        idempotencyKey: `key-${randomUUID()}`,
        payloadHash: 'a'.repeat(64),
        status: 'IN_FLIGHT',
        startedAt: now,
        retentionUntil: new Date('2033-12-10T12:00:00Z'),
      },
    });
    const intent = await createIntent({
      paymentRef,
      requestedAt: stale,
      approvalId: idempotency.idempotencyId,
    });
    const resume = new FixedResume();
    const worker = new RefundRecoveryWorker(recovery, resume, completion);

    await expect(worker.runOnce(now)).resolves.toBe(1);
    await expect(worker.runOnce(now)).resolves.toBe(0);

    expect(resume.credited).toEqual([intent.refundRequestId]);
    const payment = await prisma.payment.findUniqueOrThrow({ where: { paymentRef } });
    expect(payment.state).toBe('REFUNDED');
    const saved = await prisma.refundRequest.findUniqueOrThrow({
      where: { refundRequestId: intent.refundRequestId },
    });
    expect(saved.status).toBe('APPROVED');
    expect(saved.decidedAt).toEqual(now);
    const record = await prisma.refundRecord.findUniqueOrThrow({
      where: { refundRequestId: intent.refundRequestId },
    });
    expect(record).toMatchObject({
      refundType: 'FULL_REVERSAL',
      status: 'POSTED',
      principalEgp: expect.anything(),
      feeEgp: expect.anything(),
      commissionEgp: expect.anything(),
    });
    expect(record.principalEgp.toFixed(2)).toBe('100.00');
    expect(record.feeEgp.toFixed(2)).toBe('2.50');
    expect(record.commissionEgp.toFixed(2)).toBe('0.00');
    const stored = await prisma.idempotencyRecord.findUniqueOrThrow({
      where: { idempotencyId: idempotency.idempotencyId },
    });
    expect(stored).toMatchObject({ status: 'COMPLETED', responseStatus: 200 });
    const events = await prisma.outboxEvent.findMany({
      where: { aggregateId: { in: [paymentRef, intent.refundRequestId] } },
    });
    expect(events.map((event) => event.eventType).sort()).toEqual([
      'payment.refunded',
      'refund.approved',
    ]);
  });

  it('S3-REF-02 - records a failed attempt with backoff instead of moving money twice', async () => {
    const paymentRef = nextRef();
    await createPayment(paymentRef, 'REFUNDREQUESTED');
    const intent = await createIntent({
      paymentRef,
      requestedAt: stale,
      approvalId: randomUUID(),
    });
    const failing = new (class extends RefundResumePort {
      async credit(): Promise<RefundCredit> {
        throw new Error('S2 unavailable');
      }
    })();
    const worker = new RefundRecoveryWorker(recovery, failing, completion);

    await expect(worker.runOnce(now)).resolves.toBe(0);

    const saved = await prisma.refundRequest.findUniqueOrThrow({
      where: { refundRequestId: intent.refundRequestId },
    });
    expect(saved.status).toBe('REQUESTED');
    expect(saved.attempts).toBe(1);
    expect(saved.lastError).toBe('S2 unavailable');
    expect(saved.nextAttemptAt?.getTime()).toBe(now.getTime() + 60_000);
    const payment = await prisma.payment.findUniqueOrThrow({ where: { paymentRef } });
    expect(payment.state).toBe('REFUNDREQUESTED');
  });

  it('S3-REF-02 - treats the cutoff as exclusive and honours the batch limit', async () => {
    const atCutoffRef = nextRef();
    const olderRef = nextRef();
    const oldestRef = nextRef();
    for (const ref of [atCutoffRef, olderRef, oldestRef]) {
      await createPayment(ref);
    }
    const atCutoff = await createIntent({
      paymentRef: atCutoffRef,
      requestedAt: requestedBefore,
      approvalId: randomUUID(),
    });
    const older = await createIntent({
      paymentRef: olderRef,
      requestedAt: stale,
      approvalId: randomUUID(),
    });
    const oldest = await createIntent({
      paymentRef: oldestRef,
      requestedAt: new Date(stale.getTime() - 1000),
      approvalId: randomUUID(),
    });

    const found = await recovery.findRecoverable(now, requestedBefore, 5, 2);

    expect(found.map((row) => row.refundRequestId)).toEqual([
      oldest.refundRequestId,
      older.refundRequestId,
    ]);
    expect(
      await prisma.refundRequest.findUnique({
        where: { refundRequestId: atCutoff.refundRequestId },
      }),
    ).not.toBeNull();
  });

  it('S3-REF-02 - truncates the last error', async () => {
    const paymentRef = nextRef();
    await createPayment(paymentRef);
    const row = await createIntent({ paymentRef, requestedAt: stale, approvalId: randomUUID() });

    await recovery.markAttempt(row.refundRequestId, 'x'.repeat(300), new Date(now));

    const attempted = await prisma.refundRequest.findUniqueOrThrow({
      where: { refundRequestId: row.refundRequestId },
    });
    expect(attempted.lastError).toHaveLength(255);
    expect(attempted.attempts).toBe(1);
  });
});
