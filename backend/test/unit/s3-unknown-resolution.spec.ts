import { jest } from '@jest/globals';
import { HttpException, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../apps/s3-payment-orchestration/src/app.module';
import { PrismaService } from '../../apps/s3-payment-orchestration/src/database/prisma.service';
import { BillerIntegrationError } from '../../apps/s3-payment-orchestration/src/payments/ports/biller-integration-port.port';
import { StepUpVerificationPort } from '../../apps/s3-payment-orchestration/src/step-up/step-up-verification.port';
import { UnknownResolutionService } from '../../apps/s3-payment-orchestration/src/unknown-resolution/unknown-resolution-service.service';
import { buildServiceHarness } from '../harness';
import { actor, buildS3, paymentRow, uuid } from '../doubles/s3-fakes';

const NOW = new Date('2026-12-17T12:00:00Z');
const BILLER_EVENT = '00000000-0000-4000-8000-000000000777';

async function arrange(state: 'UNKNOWN' | 'PENDINGBATCH', retryCreatedAt = NOW) {
  const built = buildS3();
  const payment = await built.payments.create(
    paymentRow({ state, stateVersion: 3, updatedAt: retryCreatedAt }),
  );
  const retry = await built.retries.create({
    paymentRef: payment.paymentRef,
    retryKind: state === 'PENDINGBATCH' ? 'BATCH_RESULT' : 'TIMEOUT_REQUERY',
    attemptNo: 1,
    maxAttempts: 3,
    nextDueAt: retryCreatedAt,
    status: 'PENDING',
    lastResult: 'scheduled',
    createdAt: retryCreatedAt,
  });
  return { built, payment, retry };
}

describe('S3-UNKNOWN-01 - biller query and result ports', () => {
  it('S3-UNKNOWN-01 - queryStatus maps SUCCESS, REFUSED and PENDING from the biller', async () => {
    const built = buildS3();
    const ref = 'PL-2026-000123';

    built.biller.paymentResult = { outcome: 'SUCCESS', reference: 'B-1' };
    await expect(built.query.queryStatus(ref)).resolves.toMatchObject({ outcome: 'SUCCESS' });

    built.biller.paymentResult = { outcome: 'REFUSED', code: 'DECLINED' };
    await expect(built.query.queryStatus(ref)).resolves.toMatchObject({ outcome: 'REFUSED' });

    built.biller.paymentResult = { outcome: 'PENDING' };
    await expect(built.query.queryStatus(ref)).resolves.toMatchObject({ outcome: 'PENDING' });
    expect(built.biller.queryCalls).toEqual([ref, ref, ref]);
  });

  it('S3-UNKNOWN-01 - a biller timeout keeps the retry pending, it does not resolve', async () => {
    const { built, payment, retry } = await arrange('UNKNOWN');
    built.biller.queryError = new BillerIntegrationError('TIMEOUT', 'no answer');

    await expect(built.query.queryStatus(payment.paymentRef)).rejects.toBeInstanceOf(
      BillerIntegrationError,
    );

    expect(built.payments.rows.get(payment.paymentRef)?.state).toBe('UNKNOWN');
    expect(built.retries.rows.find((row) => row.retryId === retry.retryId)?.status).toBe('PENDING');
    expect(built.ledger.settleCount).toBe(0);
    expect(built.ledger.releaseCount).toBe(0);
  });

  it('S3-UNKNOWN-01 - a success result applies T10 to Completed once', async () => {
    const { built, payment, retry } = await arrange('UNKNOWN');

    const view = await built.results.applyResult({
      paymentRef: payment.paymentRef,
      result: { outcome: 'SUCCESS', reference: 'B-1' },
      now: NOW,
    });

    expect(view.state).toBe('COMPLETED');
    expect(built.ledger.settleCount).toBe(1);
    expect(built.retries.rows.find((row) => row.retryId === retry.retryId)?.status).toBe('DONE');
    expect(built.history.rows).toHaveLength(1);
  });

  it('S3-UNKNOWN-01 - a refusal result applies T11 to Failed once', async () => {
    const { built, payment, retry } = await arrange('UNKNOWN');

    const view = await built.results.applyResult({
      paymentRef: payment.paymentRef,
      result: { outcome: 'REFUSED', code: 'DECLINED' },
      now: NOW,
    });

    expect(view.state).toBe('FAILED');
    expect(built.ledger.releaseCount).toBe(1);
    expect(built.refunds.rows).toEqual([
      expect.objectContaining({ refundType: 'HOLD_RELEASE', status: 'POSTED' }),
    ]);
    expect(built.retries.rows.find((row) => row.retryId === retry.retryId)?.status).toBe('DONE');
  });

  it('S3-UNKNOWN-01 - a batch success/failure applies T12/T13', async () => {
    const success = await arrange('PENDINGBATCH');
    const successView = await success.built.results.applyResult({
      paymentRef: success.payment.paymentRef,
      result: { outcome: 'SUCCESS' },
      now: NOW,
    });
    expect(successView.state).toBe('COMPLETED');
    expect(success.built.ledger.settleCount).toBe(1);

    const failure = await arrange('PENDINGBATCH');
    const failureView = await failure.built.results.applyResult({
      paymentRef: failure.payment.paymentRef,
      result: { outcome: 'REFUSED' },
      now: NOW,
    });
    expect(failureView.state).toBe('FAILED');
    expect(failure.built.ledger.releaseCount).toBe(1);
  });

  it('S3-UNKNOWN-01 - no NetCo result by T+2 applies T14 to Unknown', async () => {
    const batchStart = new Date('2026-12-15T09:00:00Z');
    const { built, payment } = await arrange('PENDINGBATCH', batchStart);

    const now = new Date('2026-12-17T12:00:00Z');
    const view = await built.results.applyResult({
      paymentRef: payment.paymentRef,
      result: null,
      now,
    });

    expect(view.state).toBe('UNKNOWN');
    expect(built.ledger.releaseCount).toBe(0);
    expect(built.ledger.settleCount).toBe(0);
    expect(built.outbox.events.map((event) => event.eventType)).toEqual(
      expect.arrayContaining(['payment.unknown', 'payment.escalated']),
    );
  });

  it('S3-UNKNOWN-01 - a stale expected version loses the CAS and writes no history', async () => {
    const { built, payment } = await arrange('UNKNOWN');
    await built.results.applyResult({
      paymentRef: payment.paymentRef,
      result: { outcome: 'SUCCESS' },
      now: NOW,
    });
    const historyAfterFirst = built.history.rows.length;

    // A second worker still holding the pre-resolution snapshot.
    built.payments.rows.set(payment.paymentRef, { ...payment });
    await built.results.applyResult({
      paymentRef: payment.paymentRef,
      result: { outcome: 'SUCCESS' },
      now: NOW,
    });

    expect(built.history.rows).toHaveLength(historyAfterFirst);
    expect(built.payments.rows.get(payment.paymentRef)?.state).toBe('COMPLETED');
  });

  it('S3-UNKNOWN-01 - a redelivered biller event id has one effect', async () => {
    const { built, payment } = await arrange('UNKNOWN');
    const command = {
      paymentRef: payment.paymentRef,
      result: { outcome: 'SUCCESS' as const },
      eventId: BILLER_EVENT,
      now: NOW,
    };

    await built.results.applyResult(command);
    const historyAfterFirst = built.history.rows.length;
    await built.results.applyResult(command);

    expect(built.history.rows).toHaveLength(historyAfterFirst);
    expect(built.processedEvents.rows.size).toBe(1);
    expect(built.ledger.settleCount).toBe(1);
  });

  it('S3-UNKNOWN-01 - a late success after a released payment escalates and never settles', async () => {
    const built = buildS3();
    const payment = await built.payments.create(
      paymentRow({ state: 'FAILED', stateVersion: 5, updatedAt: NOW }),
    );

    const view = await built.results.applyResult({
      paymentRef: payment.paymentRef,
      result: { outcome: 'SUCCESS' },
      now: NOW,
    });

    expect(view.state).toBe('FAILED');
    expect(built.ledger.settleCount).toBe(0);
    expect(built.outbox.events).toEqual([
      expect.objectContaining({ eventType: 'payment.escalated' }),
    ]);
    expect(built.audit.entries.map((entry) => entry.action)).toContain('PAYMENT_ESCALATED');
  });

  it('S3-UNKNOWN-01 - an unknown payment reference is 404', async () => {
    const built = buildS3();
    await expect(
      built.results.applyResult({
        paymentRef: 'PL-MISSING',
        result: { outcome: 'SUCCESS' },
        now: NOW,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('#74 - a resolved success writes one analytics row after payment.completed', async () => {
    const { built, payment } = await arrange('UNKNOWN');

    await built.results.applyResult({
      paymentRef: payment.paymentRef,
      result: { outcome: 'SUCCESS' },
      now: NOW,
    });

    expect(built.outbox.events.map((event) => event.eventType)).toEqual([
      'payment.completed',
      'payment.analytics.recorded',
    ]);
    expect(built.outbox.events[1]).toMatchObject({
      aggregateType: 'PaymentAnalytics',
      aggregateId: payment.paymentRef,
      payload: { state: 'COMPLETED', paymentCount: 1 },
      occurredAt: NOW,
    });
  });

  it('#74 - a resolved failure writes one analytics row after payment.failed', async () => {
    const { built, payment } = await arrange('UNKNOWN');

    await built.results.applyResult({
      paymentRef: payment.paymentRef,
      result: { outcome: 'REFUSED', code: 'DECLINED' },
      now: NOW,
    });

    expect(built.outbox.events.map((event) => event.eventType)).toEqual([
      'payment.failed',
      'payment.analytics.recorded',
    ]);
  });

  it('#74 - no batch result by T+2 writes no analytics row', async () => {
    const batchStart = new Date('2026-12-15T09:00:00Z');
    const { built, payment } = await arrange('PENDINGBATCH', batchStart);

    await built.results.applyResult({
      paymentRef: payment.paymentRef,
      result: null,
      now: NOW,
    });

    expect(built.outbox.events.map((event) => event.eventType)).toEqual([
      'payment.unknown',
      'payment.escalated',
    ]);
  });
});

describe('S3-UNKNOWN-01 - UnknownResolutionService', () => {
  it('S3-UNKNOWN-01 - scheduleRequery creates attempt 1 due in one minute for a live biller', async () => {
    const built = buildS3();
    const serviceId = uuid(11);
    built.catalog.add({ serviceId, batchOnly: false });
    const payment = await built.payments.create(
      paymentRow({ state: 'UNKNOWN', serviceId, stateVersion: 3 }),
    );

    const retry = await built.resolver.scheduleRequery(payment.paymentRef, NOW);

    expect(retry).toMatchObject({
      retryKind: 'TIMEOUT_REQUERY',
      attemptNo: 1,
      maxAttempts: 3,
      status: 'PENDING',
    });
    expect(retry.nextDueAt.getTime() - NOW.getTime()).toBe(60_000);
  });

  it('S3-UNKNOWN-01 - scheduleRequery for NetCo creates a BATCH_RESULT retry and never queries', async () => {
    const built = buildS3();
    const serviceId = uuid(11);
    built.catalog.add({ serviceId, batchOnly: true });
    const payment = await built.payments.create(
      paymentRow({ state: 'PENDINGBATCH', serviceId, stateVersion: 3 }),
    );

    const retry = await built.resolver.scheduleRequery(payment.paymentRef, NOW);
    const outcome = await built.resolver.resolve(payment.paymentRef, NOW);

    expect(retry.retryKind).toBe('BATCH_RESULT');
    expect(outcome.event).toBe('REQUERY_DUE');
    expect(built.biller.queryCalls).toEqual([]);
  });

  it('S3-UNKNOWN-01 - resolve queries the biller and returns the normalized outcome', async () => {
    const { built, payment } = await arrange('UNKNOWN');
    built.biller.paymentResult = { outcome: 'SUCCESS', reference: 'B-1' };

    const outcome = await built.resolver.resolve(payment.paymentRef, NOW);

    expect(outcome.event).toBe('RESULT_SUCCESS');
    expect(outcome.result).toMatchObject({ outcome: 'SUCCESS' });
    expect(built.biller.queryCalls).toEqual([payment.paymentRef]);
  });

  it('S3-UNKNOWN-01 - applyResult marks the retry DONE and advances nothing else', async () => {
    const { built, payment, retry } = await arrange('UNKNOWN');
    built.biller.paymentResult = { outcome: 'SUCCESS' };
    const outcome = await built.resolver.resolve(payment.paymentRef, NOW);

    const view = await built.resolver.applyResult(outcome);

    expect(view.state).toBe('COMPLETED');
    expect(built.retries.rows.find((row) => row.retryId === retry.retryId)).toMatchObject({
      status: 'DONE',
      attemptNo: 1,
    });
  });

  it('S3-UNKNOWN-01 - exhaustion marks EXHAUSTED and escalates without releasing', async () => {
    const { built, payment, retry } = await arrange('UNKNOWN');
    retry.attemptNo = retry.maxAttempts;
    built.biller.paymentResult = { outcome: 'PENDING' };

    const outcome = await built.resolver.resolve(payment.paymentRef, NOW);

    expect(outcome.retry?.status).toBe('EXHAUSTED');
    expect(built.payments.rows.get(payment.paymentRef)?.state).toBe('UNKNOWN');
    expect(built.ledger.releaseCount).toBe(0);
    expect(built.outbox.events).toEqual([
      expect.objectContaining({ eventType: 'payment.escalated' }),
    ]);
    expect(built.audit.entries.map((entry) => entry.action)).toContain('PAYMENT_ESCALATED');
  });

  it('S3-UNKNOWN-01 - two workers cannot resolve the same payment twice', async () => {
    const { built, payment } = await arrange('UNKNOWN');
    built.biller.paymentResult = { outcome: 'SUCCESS' };

    const [first, second] = await Promise.all([
      built.resolver.resolve(payment.paymentRef, NOW),
      built.resolver.resolve(payment.paymentRef, NOW),
    ]);
    await Promise.all([built.resolver.applyResult(first), built.resolver.applyResult(second)]);

    expect(built.payments.rows.get(payment.paymentRef)?.state).toBe('COMPLETED');
    expect(built.history.rows).toHaveLength(1);
  });
});

describe('S3-UNKNOWN-01 - support resolution', () => {
  const support = actor({ actorId: uuid(9), actorType: 'STAFF', roles: ['SUPPORT'] });
  const staffNoSupport = actor({ actorId: uuid(8), actorType: 'STAFF', roles: ['ADMIN'] });
  const customer = actor({ actorId: uuid(1), actorType: 'CUSTOMER' });
  const KEY = 'resolve-key-12345678';

  async function unknownPayment(overrides: Record<string, unknown> = {}) {
    const built = buildS3();
    const payment = await built.payments.create(
      paymentRow({ state: 'UNKNOWN', stateVersion: 3, ...overrides }),
    );
    return { built, payment, paymentRef: payment.paymentRef };
  }

  async function errorCode(promise: Promise<unknown>): Promise<string> {
    try {
      await promise;
    } catch (error) {
      const response = (error as HttpException).getResponse() as { code?: string };
      return response?.code ?? 'NO_CODE';
    }
    throw new Error('expected the call to reject');
  }

  it('S3-UNKNOWN-01 - SUPPORT resolves an Unknown payment and gets the PaymentView', async () => {
    const { built, paymentRef } = await unknownPayment();

    const view = await built.resolver.resolveUnknownPayment(
      paymentRef,
      { outcome: 'COMPLETED', evidence: 'biller confirmed capture' },
      undefined,
      support,
    );

    expect(view).toMatchObject({
      paymentRef,
      state: 'COMPLETED',
      stateVersion: 4,
      completedAt: expect.any(String),
    });
    expect(built.ledger.settleCount).toBe(1);
  });

  it('S3-UNKNOWN-01 - a missing payment is 404 and a non-Unknown payment is 409', async () => {
    const { built } = await unknownPayment();
    const request = { outcome: 'COMPLETED' as const, evidence: 'support evidence' };

    await expect(
      built.resolver.resolveUnknownPayment('PL-MISSING', request, undefined, support),
    ).rejects.toMatchObject({ status: 404 });

    const completed = await built.payments.create(paymentRow({ state: 'COMPLETED' }));
    await expect(
      built.resolver.resolveUnknownPayment(completed.paymentRef, request, undefined, support),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('S3-UNKNOWN-01 - a CUSTOMER/AGENT or STAFF without SUPPORT is 403', async () => {
    const { built, paymentRef } = await unknownPayment();
    const request = { outcome: 'COMPLETED' as const, evidence: 'support evidence' };

    await expect(
      built.resolver.resolveUnknownPayment(paymentRef, request, undefined, staffNoSupport),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      built.resolver.resolveUnknownPayment(paymentRef, request, undefined, customer),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('S3-UNKNOWN-01 - settled funds resolve to Completed even when FAILED is requested', async () => {
    const { built, payment, paymentRef } = await unknownPayment();
    await built.funds.settle(payment);

    const view = await built.resolver.resolveUnknownPayment(
      paymentRef,
      { outcome: 'FAILED', evidence: 'support believed it failed' },
      undefined,
      support,
    );

    expect(view.state).toBe('COMPLETED');
    expect(built.ledger.releaseCount).toBe(0);
  });

  it('S3-UNKNOWN-01 - a released hold resolves to Failed even when COMPLETED is requested', async () => {
    const { built, payment, paymentRef } = await unknownPayment();
    await built.funds.release(payment);

    const view = await built.resolver.resolveUnknownPayment(
      paymentRef,
      { outcome: 'COMPLETED', evidence: 'support believed it captured' },
      undefined,
      support,
    );

    expect(view.state).toBe('FAILED');
    expect(built.ledger.settleCount).toBe(0);
  });

  it('S3-UNKNOWN-01 - neither effect plus FAILED releases then fails', async () => {
    const { built, paymentRef } = await unknownPayment();

    const view = await built.resolver.resolveUnknownPayment(
      paymentRef,
      { outcome: 'FAILED', evidence: 'biller has no record of the payment' },
      undefined,
      support,
    );

    expect(view.state).toBe('FAILED');
    expect(built.ledger.releaseCount).toBe(1);
    expect(built.refunds.rows).toEqual([
      expect.objectContaining({ refundType: 'HOLD_RELEASE', status: 'POSTED' }),
    ]);
  });

  it('S3-UNKNOWN-01 - an unconfirmed ledger is 409, keeps Unknown and releases nothing', async () => {
    const { built, paymentRef } = await unknownPayment();
    const saga = await built.sagas.start('payment_settle', paymentRef, [
      { step: 'settle_funds', compensation: 'reverse_settle' },
    ]);
    built.ledger.steps.set(`${saga.sagaId}:settle_funds`, { status: 'UNKNOWN' });

    await expect(
      built.resolver.resolveUnknownPayment(
        paymentRef,
        { outcome: 'FAILED', evidence: 'no confirmation' },
        undefined,
        support,
      ),
    ).rejects.toMatchObject({ status: 409 });

    expect(built.payments.rows.get(paymentRef)?.state).toBe('UNKNOWN');
    expect(built.ledger.releaseCount).toBe(0);
  });

  it('S3-UNKNOWN-01 - the full evidence is stored and a 255 prefix is in history/audit', async () => {
    const { built, paymentRef } = await unknownPayment();
    const evidence = 'e'.repeat(500);

    await built.resolver.resolveUnknownPayment(
      paymentRef,
      { outcome: 'FAILED', evidence },
      undefined,
      support,
    );

    expect(
      (built.payments.rows.get(paymentRef) as { resolutionEvidence?: string }).resolutionEvidence,
    ).toBe(evidence);
    expect(built.history.rows.at(-1)?.reason).toHaveLength(255);
    expect(built.audit.entries.at(-1)?.reason).toHaveLength(255);
  });

  it('S3-UNKNOWN-01 - an optional idempotency key replays the stored response', async () => {
    const { built, paymentRef } = await unknownPayment();
    const request = { outcome: 'COMPLETED' as const, evidence: 'biller confirmed' };

    const first = await built.resolver.resolveUnknownPayment(paymentRef, request, KEY, support);
    const second = await built.resolver.resolveUnknownPayment(paymentRef, request, KEY, support);

    expect(second).toEqual(first);
    expect(built.history.rows).toHaveLength(1);
  });

  it('S3-UNKNOWN-01 - the same key with different evidence is 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const { built, paymentRef } = await unknownPayment();
    await built.resolver.resolveUnknownPayment(
      paymentRef,
      { outcome: 'COMPLETED', evidence: 'biller confirmed' },
      KEY,
      support,
    );

    await expect(
      errorCode(
        built.resolver.resolveUnknownPayment(
          paymentRef,
          { outcome: 'COMPLETED', evidence: 'different evidence' },
          KEY,
          support,
        ),
      ),
    ).resolves.toBe('IDEMPOTENCY_KEY_REUSED');
  });
});

describe('S3-UNKNOWN-01 - resolution route', () => {
  let app: INestApplication;
  let svc: { resolveUnknownPayment: jest.Mock };
  const SUPPORT_HEADERS = {
    'x-actor-id': uuid(9),
    'x-actor-type': 'STAFF',
    'x-actor-roles': 'SUPPORT',
    'x-session-id': uuid(2),
  };
  const STEP_UP_HEADERS = { 'x-step-up-token': 'su_test', ...SUPPORT_HEADERS };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    svc = {
      resolveUnknownPayment: jest.fn(async () => ({ paymentRef: 'p1', state: 'COMPLETED' })),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [
        { token: UnknownResolutionService, value: svc },
        { token: StepUpVerificationPort, value: { verify: jest.fn(async () => undefined) } },
      ],
    });
    app = built.app;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => svc.resolveUnknownPayment.mockClear());

  it('S3-UNKNOWN-01 - SUPPORT resolves through the route with body, key and actor', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/support/payments/p1/resolution')
      .set({ ...STEP_UP_HEADERS, 'idempotency-key': 'resolve-key-12345678' })
      .send({ outcome: 'COMPLETED', evidence: 'provider confirmed success' });

    expect(res.status).toBe(200);
    expect(svc.resolveUnknownPayment).toHaveBeenCalledWith(
      'p1',
      { outcome: 'COMPLETED', evidence: 'provider confirmed success' },
      'resolve-key-12345678',
      expect.objectContaining({ actorType: 'STAFF', roles: ['SUPPORT'] }),
    );
  });

  it('S3-UNKNOWN-01 - the route requires the PAYMENT_RESOLVE step-up token', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/support/payments/p1/resolution')
      .set(SUPPORT_HEADERS)
      .send({ outcome: 'COMPLETED', evidence: 'provider confirmed success' });

    expect(res.status).toBe(401);
    expect(svc.resolveUnknownPayment).not.toHaveBeenCalled();
  });

  it('S3-UNKNOWN-01 - a CUSTOMER actor is rejected before the service', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/support/payments/p1/resolution')
      .set({
        'x-step-up-token': 'su_test',
        'x-actor-id': uuid(1),
        'x-actor-type': 'CUSTOMER',
        'x-session-id': uuid(2),
      })
      .send({ outcome: 'COMPLETED', evidence: 'provider confirmed success' });

    expect(res.status).toBe(403);
    expect(svc.resolveUnknownPayment).not.toHaveBeenCalled();
  });

  it('S3-UNKNOWN-01 - the outcome DTO rejects an unknown value', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/support/payments/p1/resolution')
      .set(STEP_UP_HEADERS)
      .send({ outcome: 'MAYBE', evidence: 'provider confirmed success' });

    expect(res.status).toBe(400);
    expect(svc.resolveUnknownPayment).not.toHaveBeenCalled();
  });

  it('S3-UNKNOWN-01 - the evidence DTO rejects fewer than 3 characters', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/support/payments/p1/resolution')
      .set(STEP_UP_HEADERS)
      .send({ outcome: 'COMPLETED', evidence: 'x' });

    expect(res.status).toBe(400);
    expect(svc.resolveUnknownPayment).not.toHaveBeenCalled();
  });
});
