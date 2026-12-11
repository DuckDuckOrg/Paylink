import { jest } from '@jest/globals';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import type { RefundCredit } from '../../apps/s3-payment-orchestration/src/payments/ports/refund-resume.port';
import { RefundResumePort } from '../../apps/s3-payment-orchestration/src/payments/ports/refund-resume.port';
import {
  PrismaRefundRecoveryRepository,
  RefundIntent,
} from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-recovery.repository';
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

// A real database engine may need longer than the 5s default on first connect.
jest.setTimeout(30_000);

class FixedResume extends RefundResumePort {
  readonly credited: string[] = [];

  async credit(intent: RefundIntent): Promise<RefundCredit> {
    this.credited.push(intent.refundRequestId);
    return { ledgerTransactionId: '00000000-0000-4000-8000-000000000001' };
  }
}

describeDb('S3-REF-02 - refund recovery on Postgres', () => {
  let prisma: PrismaService;
  let repository: PrismaRefundRecoveryRepository;
  const paymentRef = 'PL-IT-0001';
  let sequence = 0;

  const now = new Date('2026-12-10T12:00:00Z');
  const requestedBefore = new Date(now.getTime() - REFUND_RECOVERY_AFTER_MS);
  const stale = new Date(requestedBefore.getTime() - 1);

  beforeAll(async () => {
    prisma = new PrismaService({ get: () => url } as unknown as ConfigService);
    repository = new PrismaRefundRecoveryRepository(prisma);
    await prisma.refundRequest.deleteMany({ where: { paymentRef } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateType: 'RefundRequest' } });
    await prisma.payment.deleteMany({ where: { paymentRef } });
    await prisma.payment.create({
      data: {
        paymentRef,
        customerId: '00000000-0000-4000-8000-000000000010',
        walletId: '00000000-0000-4000-8000-000000000011',
        billerId: '00000000-0000-4000-8000-000000000012',
        serviceId: '00000000-0000-4000-8000-000000000013',
        amountEgp: '100.00',
        feeEgp: '1.50',
        totalEgp: '101.50',
        currency: 'EGP',
        state: 'COMPLETED',
        actorType: 'CUSTOMER',
        actorId: '00000000-0000-4000-8000-000000000010',
      },
    });
  });

  afterAll(async () => {
    await prisma.refundRequest.deleteMany({ where: { paymentRef } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateType: 'RefundRequest' } });
    await prisma.payment.deleteMany({ where: { paymentRef } });
    await prisma.$disconnect();
  });

  const intent = (requestedAt: Date, attempts = 0) =>
    prisma.refundRequest.create({
      data: {
        refundRequestId: `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
        paymentRef,
        refundDeadline: new Date('2027-01-10T12:00:00Z'),
        status: 'REQUESTED',
        requestedAt,
        attempts,
      },
    });

  it('selects only stale, under-cap intents due for a retry', async () => {
    await prisma.refundRequest.deleteMany({ where: { paymentRef } });
    const due = await intent(stale);
    await intent(now);
    await intent(stale, 5);
    const deferred = await intent(stale);
    await prisma.refundRequest.update({
      where: { refundRequestId: deferred.refundRequestId },
      data: { nextAttemptAt: new Date(now.getTime() + 60_000) },
    });

    const found = await repository.findRecoverable(now, requestedBefore, 5, 50);

    expect(found.map((row) => row.refundRequestId)).toEqual([due.refundRequestId]);
    expect(found[0]).toEqual({ refundRequestId: due.refundRequestId, paymentRef, attempts: 0 });
  });

  it('completes once: APPROVED plus one outbox row, even when resumed twice', async () => {
    await prisma.refundRequest.deleteMany({ where: { paymentRef } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateType: 'RefundRequest' } });
    const row = await intent(stale);
    const resume = new FixedResume();
    const worker = new RefundRecoveryWorker(repository, resume);

    await expect(worker.runOnce(now)).resolves.toBe(1);
    await expect(worker.runOnce(now)).resolves.toBe(0);

    const saved = await prisma.refundRequest.findUniqueOrThrow({
      where: { refundRequestId: row.refundRequestId },
    });
    expect(saved.status).toBe('APPROVED');
    expect(saved.decidedAt).toEqual(now);
    expect(saved.nextAttemptAt).toBeNull();

    const events = await prisma.outboxEvent.findMany({
      where: { aggregateId: row.refundRequestId },
    });
    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe('refund.approved');
    expect(resume.credited).toEqual([row.refundRequestId]);
  });

  it('records a failed attempt with backoff instead of moving money twice', async () => {
    await prisma.refundRequest.deleteMany({ where: { paymentRef } });
    const row = await intent(stale);
    const failing = new (class extends RefundResumePort {
      async credit(): Promise<RefundCredit> {
        throw new Error('S2 unavailable');
      }
    })();
    const worker = new RefundRecoveryWorker(repository, failing);

    await expect(worker.runOnce(now)).resolves.toBe(0);

    const saved = await prisma.refundRequest.findUniqueOrThrow({
      where: { refundRequestId: row.refundRequestId },
    });
    expect(saved.status).toBe('REQUESTED');
    expect(saved.attempts).toBe(1);
    expect(saved.lastError).toBe('S2 unavailable');
    expect(saved.nextAttemptAt?.getTime()).toBe(now.getTime() + 60_000);
  });

  it('treats the cutoff as exclusive and honours the batch limit', async () => {
    await prisma.refundRequest.deleteMany({ where: { paymentRef } });
    const atCutoff = await intent(requestedBefore);
    const older = await intent(stale);
    const oldest = await intent(new Date(stale.getTime() - 1000));

    const found = await repository.findRecoverable(now, requestedBefore, 5, 2);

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

  it('truncates the last error and never re-completes a decided request', async () => {
    await prisma.refundRequest.deleteMany({ where: { paymentRef } });
    await prisma.outboxEvent.deleteMany({ where: { aggregateType: 'RefundRequest' } });
    const row = await intent(stale);

    await repository.markAttempt(row.refundRequestId, 'x'.repeat(300), new Date(now));
    const attempted = await prisma.refundRequest.findUniqueOrThrow({
      where: { refundRequestId: row.refundRequestId },
    });
    expect(attempted.lastError).toHaveLength(255);
    expect(attempted.attempts).toBe(1);

    await repository.complete(row.refundRequestId, '00000000-0000-4000-8000-000000000099', now);
    await repository.complete(row.refundRequestId, '00000000-0000-4000-8000-000000000098', now);

    const events = await prisma.outboxEvent.findMany({
      where: { aggregateId: row.refundRequestId },
    });
    expect(events).toHaveLength(1);
    expect(events[0].payload).toMatchObject({
      ledgerTransactionId: '00000000-0000-4000-8000-000000000099',
    });
  });
});
