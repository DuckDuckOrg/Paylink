import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../apps/s3-payment-orchestration/src/app.module';
import { PrismaService } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import { BillerCatalogPort } from '../../apps/s3-payment-orchestration/src/payments/ports/biller-catalog-port.port';
import { BillerIntegrationPort } from '../../apps/s3-payment-orchestration/src/payments/ports/biller-integration-port.port';
import { LedgerPort } from '../../apps/s3-payment-orchestration/src/payments/ports/ledger-port.port';
import { PaymentRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment.repository';
import { PaymentRetryRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment-retry.repository';
import { UnknownResolutionService } from '../../apps/s3-payment-orchestration/src/unknown-resolution/unknown-resolution-service.service';
import {
  actor,
  FakeBillerCatalogPort,
  FakeBillerIntegrationPort,
  MemoryLedgerPort,
} from '../doubles/s3-fakes';

const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);

describeDb('S3-UNKNOWN-01 - unknown resolution on Postgres', () => {
  const config = { get: () => url } as unknown as ConfigService;
  let prisma!: PrismaService;
  const ledger = new MemoryLedgerPort();
  const biller = new FakeBillerIntegrationPort();
  const catalog = new FakeBillerCatalogPort();
  const refs: string[] = [];
  let resolver: UnknownResolutionService;
  let payments: PaymentRepository;
  let retries: PaymentRetryRepository;

  beforeAll(async () => {
    prisma = new PrismaService(config);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(LedgerPort)
      .useValue(ledger)
      .overrideProvider(BillerIntegrationPort)
      .useValue(biller)
      .overrideProvider(BillerCatalogPort)
      .useValue(catalog)
      .compile();

    resolver = await moduleRef.resolve(UnknownResolutionService);
    payments = moduleRef.get(PaymentRepository);
    retries = moduleRef.get(PaymentRetryRepository);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  afterEach(async () => {
    for (const paymentRef of refs.splice(0)) {
      await prisma.paymentStateHistory.deleteMany({ where: { paymentRef } });
      await prisma.paymentRetry.deleteMany({ where: { paymentRef } });
      await prisma.sagaInstance.deleteMany({ where: { paymentRef } });
      await prisma.outboxEvent.deleteMany({ where: { aggregateId: paymentRef } });
      await prisma.auditRecord.deleteMany({ where: { paymentRef } });
      await prisma.refundRecord.deleteMany({ where: { paymentRef } });
      await prisma.idempotencyRecord.deleteMany({ where: { paymentRef } });
      await prisma.payment.deleteMany({ where: { paymentRef } });
    }
  });

  async function createPayment(state: 'UNKNOWN' | 'PENDINGBATCH' = 'UNKNOWN') {
    const paymentRef = `PL-IT-${randomUUID().slice(0, 8)}`;
    const serviceId = randomUUID();
    refs.push(paymentRef);
    await prisma.payment.create({
      data: {
        paymentRef,
        customerId: randomUUID(),
        walletId: randomUUID(),
        billerId: randomUUID(),
        serviceId,
        amountEgp: '100.00',
        feeEgp: '2.50',
        totalEgp: '102.50',
        currency: 'EGP',
        state,
        stateVersion: 3,
        actorType: 'SYSTEM',
        actorId: randomUUID(),
      },
    });
    catalog.add({ serviceId, batchOnly: state === 'PENDINGBATCH' });
    return { paymentRef, serviceId };
  }

  it('S3-UNKNOWN-01 - a due retry advances and a resolved payment is terminal', async () => {
    const { paymentRef } = await createPayment();
    const retry = await resolver.scheduleRequery(paymentRef);
    await prisma.paymentRetry.update({
      where: { retryId: retry.retryId },
      data: { nextDueAt: new Date(Date.now() - 1000) },
    });
    biller.paymentResult = { outcome: 'SUCCESS' };

    const outcome = await resolver.resolve(paymentRef);
    const view = await resolver.applyResult(outcome);

    expect(outcome.event).toBe('RESULT_SUCCESS');
    expect(view.state).toBe('COMPLETED');
    expect((await payments.findByRef(paymentRef))?.state).toBe('COMPLETED');
    expect((await retries.findById(retry.retryId))?.status).toBe('DONE');

    const history = await prisma.paymentStateHistory.count({ where: { paymentRef } });
    await resolver.resolve(paymentRef);
    expect(await prisma.paymentStateHistory.count({ where: { paymentRef } })).toBe(history);
  });

  it('S3-UNKNOWN-01 - two concurrent resolutions apply once', async () => {
    const { paymentRef } = await createPayment();
    await resolver.scheduleRequery(paymentRef);
    biller.paymentResult = { outcome: 'SUCCESS' };
    const outcome = await resolver.resolve(paymentRef);

    await Promise.all([resolver.applyResult(outcome), resolver.applyResult(outcome)]);

    expect(await prisma.paymentStateHistory.count({ where: { paymentRef } })).toBe(1);
    expect((await payments.findByRef(paymentRef))?.state).toBe('COMPLETED');
  });

  it('S3-UNKNOWN-01 - the evidence column round-trips the full 500 characters', async () => {
    const { paymentRef } = await createPayment();
    const evidence = 'e'.repeat(500);
    const support = actor({
      actorId: randomUUID(),
      actorType: 'STAFF',
      roles: ['SUPPORT'],
    });

    const view = await resolver.resolveUnknownPayment(
      paymentRef,
      { outcome: 'COMPLETED', evidence },
      undefined,
      support,
    );

    expect(view.state).toBe('COMPLETED');
    const row = await payments.findByRef(paymentRef);
    expect(row?.resolutionEvidence).toBe(evidence);
    expect(row?.refundDeadline).not.toBeNull();
  });

  it('S3-UNKNOWN-01 - the escalation outbox row commits with the retry exhaustion', async () => {
    const { paymentRef } = await createPayment();
    const retry = await resolver.scheduleRequery(paymentRef);
    await prisma.paymentRetry.update({
      where: { retryId: retry.retryId },
      data: { attemptNo: 3, maxAttempts: 3 },
    });
    biller.paymentResult = { outcome: 'PENDING' };

    const outcome = await resolver.resolve(paymentRef);

    expect(outcome.retry?.status).toBe('EXHAUSTED');
    expect((await payments.findByRef(paymentRef))?.state).toBe('UNKNOWN');
    expect(
      await prisma.outboxEvent.count({
        where: { aggregateId: paymentRef, eventType: 'payment.escalated' },
      }),
    ).toBe(1);
    expect(await prisma.auditRecord.count({ where: { paymentRef } })).toBe(1);
  });
});
