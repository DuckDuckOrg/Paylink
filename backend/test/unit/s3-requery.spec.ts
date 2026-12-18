import { jest } from '@jest/globals';
import type { ConfigService } from '@paylink/platform';
import { RequeryScheduler } from '../../apps/s3-payment-orchestration/src/payments/requery-scheduler.service';
import { UnknownResolverWorker } from '../../apps/s3-payment-orchestration/src/unknown-resolution/workers/unknown-resolver-worker.worker';
import { buildS3, paymentRow } from '../doubles/s3-fakes';

const NOW = new Date('2026-12-17T12:00:00Z');

const config = (values: Record<string, unknown>): ConfigService =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

describe('S3-UNKNOWN-01 - re-query scheduler and worker', () => {
  it('S3-UNKNOWN-01 - due returns only PENDING retries whose nextDueAt has passed', async () => {
    const built = buildS3();
    const payment = await built.payments.create(paymentRow({ state: 'UNKNOWN' }));
    const base = {
      paymentRef: payment.paymentRef,
      retryKind: 'TIMEOUT_REQUERY' as const,
      attemptNo: 1,
      maxAttempts: 3,
      lastResult: 'scheduled',
    };
    const due = await built.retries.create({
      ...base,
      nextDueAt: new Date('2026-12-17T11:59:00Z'),
      status: 'PENDING',
    });
    await built.retries.create({
      ...base,
      nextDueAt: new Date('2026-12-17T13:00:00Z'),
      status: 'PENDING',
    });
    await built.retries.create({
      ...base,
      nextDueAt: new Date('2026-12-17T11:00:00Z'),
      status: 'DONE',
    });
    const scheduler = new RequeryScheduler(built.retries, built.resolver);

    const rows = await scheduler.due(NOW);

    expect(rows.map((row) => row.retryId)).toEqual([due.retryId]);
  });

  it('S3-UNKNOWN-01 - runDue processes each due retry and returns the count', async () => {
    const built = buildS3();
    for (let i = 0; i < 2; i += 1) {
      const payment = await built.payments.create(paymentRow({ state: 'UNKNOWN' }));
      await built.retries.create({
        paymentRef: payment.paymentRef,
        retryKind: 'TIMEOUT_REQUERY',
        attemptNo: 1,
        maxAttempts: 3,
        nextDueAt: new Date('2026-12-17T11:00:00Z'),
        status: 'PENDING',
        lastResult: 'scheduled',
      });
    }
    built.biller.paymentResult = { outcome: 'SUCCESS' };
    const scheduler = new RequeryScheduler(built.retries, built.resolver);

    const processed = await scheduler.runDue(NOW);

    expect(processed).toBe(2);
    expect([...built.payments.rows.values()].every((row) => row.state === 'COMPLETED')).toBe(true);
    expect(built.retries.rows.every((row) => row.status === 'DONE')).toBe(true);
  });

  it('S3-UNKNOWN-01 - one failing retry does not stop the batch and is rescheduled', async () => {
    const built = buildS3();
    const broken = await built.retries.create({
      paymentRef: 'PL-MISSING',
      retryKind: 'TIMEOUT_REQUERY',
      attemptNo: 1,
      maxAttempts: 3,
      nextDueAt: new Date('2026-12-17T11:00:00Z'),
      status: 'PENDING',
      lastResult: 'scheduled',
    });
    const payment = await built.payments.create(paymentRow({ state: 'UNKNOWN' }));
    await built.retries.create({
      paymentRef: payment.paymentRef,
      retryKind: 'TIMEOUT_REQUERY',
      attemptNo: 1,
      maxAttempts: 3,
      nextDueAt: new Date('2026-12-17T11:00:00Z'),
      status: 'PENDING',
      lastResult: 'scheduled',
    });
    built.biller.paymentResult = { outcome: 'SUCCESS' };
    const scheduler = new RequeryScheduler(built.retries, built.resolver);

    const processed = await scheduler.runDue(NOW);

    expect(processed).toBe(1);
    const rescheduled = built.retries.rows.find((row) => row.retryId === broken.retryId);
    expect(rescheduled?.status).toBe('PENDING');
    expect(rescheduled!.nextDueAt.getTime()).toBeGreaterThan(NOW.getTime());
  });

  it('S3-UNKNOWN-01 - the timer is disabled by config, unrefs and clears on destroy', () => {
    const scheduler = { runDue: jest.fn(async () => 0) };
    const worker = new UnknownResolverWorker(
      scheduler as unknown as RequeryScheduler,
      config({ unknownResolverEnabled: true, unknownResolverIntervalMs: 1000 }),
    );

    expect((worker as unknown as { timer?: unknown }).timer).toBeUndefined();
    worker.onApplicationBootstrap();
    const timer = (worker as unknown as { timer?: NodeJS.Timeout }).timer;
    expect(timer).toBeDefined();
    expect(timer!.hasRef()).toBe(false);
    worker.onModuleDestroy();
    expect((worker as unknown as { timer?: unknown }).timer).toBeUndefined();

    const disabled = new UnknownResolverWorker(
      scheduler as unknown as RequeryScheduler,
      config({ unknownResolverEnabled: false }),
    );
    disabled.onApplicationBootstrap();
    expect((disabled as unknown as { timer?: unknown }).timer).toBeUndefined();
  });

  it('S3-UNKNOWN-01 - tick runs the scheduler once', async () => {
    const scheduler = { runDue: jest.fn(async () => 0) };
    const worker = new UnknownResolverWorker(
      scheduler as unknown as RequeryScheduler,
      config({ unknownResolverEnabled: false }),
    );

    await worker.tick(NOW);

    expect(scheduler.runDue).toHaveBeenCalledWith(NOW);
  });
});
