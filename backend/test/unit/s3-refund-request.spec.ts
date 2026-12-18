import { HttpException } from '@nestjs/common';
import { payloadHash } from '../../apps/s3-payment-orchestration/src/payments/domain/payload-hash';
import { refundEligibility } from '../../apps/s3-payment-orchestration/src/payments/domain/refund-eligibility';
import { REFUND_REQUEST_ENDPOINT } from '../../apps/s3-payment-orchestration/src/payments/payments.service';
import {
  actor,
  buildS3,
  paymentRow,
  refundRecordRow,
  refundRequestRow,
  uuid,
} from '../doubles/s3-fakes';

const now = new Date('2026-12-17T12:00:00.000Z');
const deadline = new Date('2026-12-18T12:00:00.000Z');
const customer = uuid(1);
const otherCustomer = uuid(2);
const agent = uuid(3);
const KEY = 'refund-key-12345678';
const REASON = 'Biller confirmed the bill was already paid.';

function eligible(overrides: Partial<Parameters<typeof refundEligibility>[0]> = {}) {
  return refundEligibility({
    payment: paymentRow({ state: 'COMPLETED', refundDeadline: deadline }),
    now,
    hasOpenRequest: false,
    holdReleasePosted: false,
    ...overrides,
  });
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

async function arrange(overrides: Record<string, unknown> = {}) {
  const built = buildS3();
  const payment = await built.payments.create(
    paymentRow({
      customerId: customer,
      state: 'COMPLETED',
      stateVersion: 3,
      refundDeadline: deadline,
      completedAt: new Date('2026-12-01T12:00:00Z'),
      ...overrides,
    }),
  );
  return { built, payment };
}

describe('S3-REF-01 - refund eligibility', () => {
  it('S3-REF-01 - Completed before the deadline with no open request is eligible', () => {
    expect(eligible()).toEqual({ kind: 'ELIGIBLE' });
  });

  it('S3-REF-01 - Completed at exactly refundDeadline is still eligible', () => {
    expect(eligible({ now: deadline })).toEqual({ kind: 'ELIGIBLE' });
  });

  it('S3-REF-01 - one millisecond after the deadline is REFUND_WINDOW_CLOSED', () => {
    expect(eligible({ now: new Date(deadline.getTime() + 1) })).toEqual({
      kind: 'WINDOW_CLOSED',
    });
  });

  it('S3-REF-01 - a null refundDeadline is not refundable', () => {
    expect(eligible({ payment: paymentRow({ state: 'COMPLETED', refundDeadline: null }) })).toEqual(
      { kind: 'WINDOW_CLOSED' },
    );
  });

  it('S3-REF-01 - an open request is ALREADY_OPEN', () => {
    expect(eligible({ hasOpenRequest: true })).toEqual({ kind: 'ALREADY_OPEN' });
  });

  it('S3-REF-01 - a Failed payment with a posted hold release is HOLD_ALREADY_RELEASED', () => {
    expect(
      eligible({
        payment: paymentRow({ state: 'FAILED', refundDeadline: null }),
        holdReleasePosted: true,
      }),
    ).toEqual({ kind: 'NOTHING_TO_REFUND' });
  });

  it('S3-REF-01 - a Failed payment without a posted release is NOT_SETTLED', () => {
    expect(eligible({ payment: paymentRow({ state: 'FAILED', refundDeadline: null }) })).toEqual({
      kind: 'NOT_SETTLED',
    });
  });

  it.each(['UNKNOWN', 'PENDINGBATCH', 'SENTTOBILLER', 'REFUNDREQUESTED', 'REFUNDED'] as const)(
    'S3-REF-01 - %s is NOT_REFUNDABLE',
    (state) => {
      expect(eligible({ payment: paymentRow({ state, refundDeadline: deadline }) })).toEqual({
        kind: 'NOT_REFUNDABLE',
      });
    },
  );
});

describe('S3-REF-01 - requestRefund', () => {
  it('S3-REF-01 - the owning customer opens a request and the payment becomes RefundRequested', async () => {
    const { built, payment } = await arrange();

    const view = await built.service.requestRefund(
      payment.paymentRef,
      { reason: REASON },
      KEY,
      actor({ actorId: customer }),
    );

    expect(view).toMatchObject({
      paymentRef: payment.paymentRef,
      status: 'REQUESTED',
      priorState: 'COMPLETED',
      reasonCode: null,
    });
    expect(built.payments.rows.get(payment.paymentRef)).toMatchObject({
      state: 'REFUNDREQUESTED',
      stateVersion: 4,
    });
    expect(built.refundRequests.rows).toHaveLength(1);
  });

  it('S3-REF-01 - the assisting agent may open a request for its payment', async () => {
    const { built, payment } = await arrange({ agentId: agent, customerId: otherCustomer });

    const view = await built.service.requestRefund(
      payment.paymentRef,
      { reason: REASON },
      KEY,
      actor({ actorId: agent, actorType: 'AGENT' }),
    );

    expect(view).toMatchObject({ paymentRef: payment.paymentRef, status: 'REQUESTED' });
  });

  it('S3-REF-01 - another customer is 403 and an unknown payment is 404', async () => {
    const { built, payment } = await arrange();

    await expect(
      built.service.requestRefund(
        payment.paymentRef,
        { reason: REASON },
        KEY,
        actor({ actorId: otherCustomer }),
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      built.service.requestRefund(
        'PL-MISSING',
        { reason: REASON },
        KEY,
        actor({ actorId: customer }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('S3-REF-01 - a missing Idempotency-Key is 400', async () => {
    const { built, payment } = await arrange();

    await expect(
      built.service.requestRefund(payment.paymentRef, { reason: REASON }, undefined, actor()),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('S3-REF-01 - the same key and hash replays the stored 201', async () => {
    const { built, payment } = await arrange();
    const principal = actor({ actorId: customer });

    const first = await built.service.requestRefund(
      payment.paymentRef,
      { reason: REASON },
      KEY,
      principal,
    );
    const runs = built.unitOfWork.runs;
    const second = await built.service.requestRefund(
      payment.paymentRef,
      { reason: REASON },
      KEY,
      principal,
    );

    expect(second).toEqual(first);
    expect(built.unitOfWork.runs).toBe(runs);
    expect(built.refundRequests.rows).toHaveLength(1);
  });

  it('S3-REF-01 - the same key with a different reason is 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const { built, payment } = await arrange();
    const principal = actor({ actorId: customer });
    await built.service.requestRefund(payment.paymentRef, { reason: REASON }, KEY, principal);

    await expect(
      errorCode(
        built.service.requestRefund(
          payment.paymentRef,
          { reason: 'A different reason.' },
          KEY,
          principal,
        ),
      ),
    ).resolves.toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('S3-REF-01 - an in-flight duplicate is 409 STATE_CONFLICT', async () => {
    const { built, payment } = await arrange();
    const principal = actor({ actorId: customer });
    await built.idempotency.claim({
      actorType: 'CUSTOMER',
      actorId: customer,
      endpoint: REFUND_REQUEST_ENDPOINT,
      key: KEY,
      hash: payloadHash({
        actorType: 'CUSTOMER',
        actorId: customer,
        endpoint: REFUND_REQUEST_ENDPOINT,
        paymentRef: payment.paymentRef,
        reason: REASON,
      }),
      now: new Date(),
      retentionUntil: new Date('2033-12-17T00:00:00Z'),
    });

    await expect(
      errorCode(
        built.service.requestRefund(payment.paymentRef, { reason: REASON }, KEY, principal),
      ),
    ).resolves.toBe('STATE_CONFLICT');
  });

  it('S3-REF-01 - the request, history, audit, outbox and idempotency commit in one transaction', async () => {
    const { built, payment } = await arrange();

    await built.service.requestRefund(
      payment.paymentRef,
      { reason: REASON },
      KEY,
      actor({ actorId: customer }),
    );

    expect(built.unitOfWork.runs).toBe(1);
    expect(built.history.rows.map((row) => row.transitionEvent)).toEqual(['REFUND_REQUESTED']);
    expect(built.audit.entries.map((entry) => entry.action)).toEqual(['REFUND_REQUESTED']);
    expect(built.outbox.events.map((event) => event.eventType)).toEqual(['refund.requested']);
    const record = [...built.idempotencyRows.rows.values()][0];
    expect(record).toMatchObject({
      status: 'COMPLETED',
      responseStatus: 201,
      paymentRef: payment.paymentRef,
    });
  });

  it('S3-REF-01 - an open request is 409 without a second row', async () => {
    const { built, payment } = await arrange();
    built.refundRequests.rows.push(
      refundRequestRow({
        paymentRef: payment.paymentRef,
        status: 'REQUESTED',
        refundDeadline: deadline,
      }),
    );

    await expect(
      errorCode(
        built.service.requestRefund(
          payment.paymentRef,
          { reason: REASON },
          KEY,
          actor({ actorId: customer }),
        ),
      ),
    ).resolves.toBe('REFUND_ALREADY_OPEN');
    expect(built.refundRequests.rows).toHaveLength(1);
    expect(built.payments.rows.get(payment.paymentRef)?.state).toBe('COMPLETED');
  });

  it('S3-REF-01 - a closed window is 422 REFUND_WINDOW_CLOSED', async () => {
    const { built, payment } = await arrange({
      refundDeadline: new Date('2020-01-01T00:00:00Z'),
    });

    await expect(
      errorCode(
        built.service.requestRefund(
          payment.paymentRef,
          { reason: REASON },
          KEY,
          actor({ actorId: customer }),
        ),
      ),
    ).resolves.toBe('REFUND_WINDOW_CLOSED');
  });

  it('S3-REF-01 - a Failed payment with a posted hold release is a 200 no-op with audit only', async () => {
    const { built, payment } = await arrange({ state: 'FAILED', refundDeadline: null });
    built.refunds.rows.push(
      refundRecordRow({
        paymentRef: payment.paymentRef,
        refundType: 'HOLD_RELEASE',
        status: 'POSTED',
      }),
    );

    const view = await built.service.requestRefund(
      payment.paymentRef,
      { reason: REASON },
      KEY,
      actor({ actorId: customer }),
    );

    expect(view).toEqual({
      paymentRef: payment.paymentRef,
      status: 'REJECTED',
      reasonCode: 'HOLD_ALREADY_RELEASED',
      priorState: 'FAILED',
      refundDeadline: null,
    });
    expect(built.refundRequests.rows).toHaveLength(0);
    expect(built.resume.calls).toEqual([]);
    expect(built.audit.entries.map((entry) => entry.action)).toEqual(['REFUND_NO_OP']);
    expect(built.outbox.events).toEqual([]);
    expect([...built.idempotencyRows.rows.values()][0]).toMatchObject({
      status: 'COMPLETED',
      responseStatus: 200,
    });
  });

  it('S3-REF-01 - a Failed payment without a posted release is 422', async () => {
    const { built, payment } = await arrange({ state: 'FAILED', refundDeadline: null });

    await expect(
      errorCode(
        built.service.requestRefund(
          payment.paymentRef,
          { reason: REASON },
          KEY,
          actor({ actorId: customer }),
        ),
      ),
    ).resolves.toBe('REFUND_NOT_ALLOWED');
  });
});
