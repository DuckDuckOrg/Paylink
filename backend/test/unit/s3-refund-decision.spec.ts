import { HttpException } from '@nestjs/common';
import { actor, buildS3, paymentRow, uuid } from '../doubles/s3-fakes';

const customer = uuid(1);
const agent = uuid(3);
const support = actor({ actorId: uuid(9), actorType: 'STAFF', roles: ['SUPPORT'] });
const admin = actor({ actorId: uuid(8), actorType: 'STAFF', roles: ['ADMIN'] });
const deadline = new Date('2026-12-30T12:00:00Z');
const REASON = 'Biller confirmed the bill was already paid.';
const REQUEST_KEY = 'request-key-12345678';
const DECISION_KEY = 'decision-key-12345678';

async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const response = (error as HttpException).getResponse() as { code?: string };
    return response?.code ?? 'NO_CODE';
  }
  throw new Error('expected the call to reject');
}

async function openRequest(overrides: Record<string, unknown> = {}) {
  const built = buildS3();
  await built.payments.create(
    paymentRow({
      customerId: customer,
      state: 'COMPLETED',
      stateVersion: 3,
      refundDeadline: deadline,
      completedAt: new Date('2026-12-01T12:00:00Z'),
      ...overrides,
    }),
  );
  const paymentRef = [...built.payments.rows.keys()][0];
  const request = await built.service.requestRefund(
    paymentRef,
    { reason: REASON },
    REQUEST_KEY,
    actor({ actorId: customer }),
  );
  return { built, paymentRef, request };
}

describe('S3-REF-02 - approveRefund', () => {
  it('S3-REF-02 - SUPPORT approves an open request and the payment becomes Refunded', async () => {
    const { built, paymentRef, request } = await openRequest();

    const view = await built.service.approveRefund(
      request.refundRequestId,
      { reason: 'verified' },
      DECISION_KEY,
      support,
    );

    expect(view).toMatchObject({
      refundRequestId: request.refundRequestId,
      status: 'APPROVED',
      decidedAt: expect.any(String),
    });
    expect(built.payments.rows.get(paymentRef)).toMatchObject({ state: 'REFUNDED' });
    expect(built.refundRequests.rows[0].status).toBe('APPROVED');
  });

  it('S3-REF-02 - a non-support STAFF actor is 403 and a missing request is 404', async () => {
    const { built, request } = await openRequest();

    await expect(
      built.service.approveRefund(
        request.refundRequestId,
        { reason: 'verified' },
        DECISION_KEY,
        admin,
      ),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      built.service.approveRefund(uuid(999), { reason: 'verified' }, DECISION_KEY, support),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('S3-REF-02 - the credit is called once with the request id as its key', async () => {
    const { built, request } = await openRequest();

    await built.service.approveRefund(
      request.refundRequestId,
      { reason: 'verified' },
      DECISION_KEY,
      support,
    );

    expect(built.resume.calls).toEqual([request.refundRequestId]);
    expect([...built.resume.credits.keys()]).toEqual([request.refundRequestId]);
  });

  it('S3-REF-02 - refuses before the credit when the payment is not awaiting a decision', async () => {
    const { built, paymentRef, request } = await openRequest();
    built.payments.rows.get(paymentRef)!.state = 'COMPLETED';

    await expect(
      built.service.approveRefund(
        request.refundRequestId,
        { reason: 'verified' },
        DECISION_KEY,
        support,
      ),
    ).rejects.toMatchObject({ status: 409 });

    expect(built.resume.calls).toEqual([]);
  });

  it('S3-REF-02 - a replayed approvalId or idempotency key returns the stored result', async () => {
    const { built, request } = await openRequest();
    const first = await built.service.approveRefund(
      request.refundRequestId,
      { reason: 'verified' },
      DECISION_KEY,
      support,
    );

    const second = await built.service.approveRefund(
      request.refundRequestId,
      { reason: 'verified' },
      DECISION_KEY,
      support,
    );

    expect(second).toEqual(first);
    expect(built.resume.calls).toHaveLength(1);
  });

  it('S3-REF-02 - the same key with another reason is 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const { built, request } = await openRequest();
    await built.service.approveRefund(
      request.refundRequestId,
      { reason: 'verified' },
      DECISION_KEY,
      support,
    );

    await expect(
      errorCode(
        built.service.approveRefund(
          request.refundRequestId,
          { reason: 'another reason' },
          DECISION_KEY,
          support,
        ),
      ),
    ).resolves.toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('S3-REF-02 - an already decided request is 409', async () => {
    const { built, request } = await openRequest();
    await built.service.approveRefund(
      request.refundRequestId,
      { reason: 'verified' },
      DECISION_KEY,
      support,
    );

    await expect(
      errorCode(
        built.service.approveRefund(
          request.refundRequestId,
          { reason: 'verified again' },
          'another-key-12345678',
          support,
        ),
      ),
    ).resolves.toBe('STATE_CONFLICT');
  });

  it('S3-REF-02 - an unknown credit keeps RefundRequested and returns 503', async () => {
    const { built, paymentRef, request } = await openRequest();
    built.resume.failBeforeCredit = 1;

    await expect(
      built.service.approveRefund(
        request.refundRequestId,
        { reason: 'verified' },
        DECISION_KEY,
        support,
      ),
    ).rejects.toMatchObject({ status: 503 });

    expect(built.payments.rows.get(paymentRef)?.state).toBe('REFUNDREQUESTED');
    expect(built.refundRequests.rows[0]).toMatchObject({
      status: 'REQUESTED',
      approvalId: expect.any(String),
    });
    await expect(
      errorCode(
        built.service.rejectRefund(
          request.refundRequestId,
          { reason: 'reject after credit' },
          'another-key-12345678',
          support,
        ),
      ),
    ).resolves.toBe('STATE_CONFLICT');
  });

  it('S3-REF-02 - a retry after a committed but unacknowledged credit completes T17 without a second credit', async () => {
    const { built, paymentRef, request } = await openRequest();
    built.resume.failAfterCredit = 1;

    await expect(
      built.service.approveRefund(
        request.refundRequestId,
        { reason: 'verified' },
        DECISION_KEY,
        support,
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(built.payments.rows.get(paymentRef)?.state).toBe('REFUNDREQUESTED');

    await built.service.approveRefund(
      request.refundRequestId,
      { reason: 'verified' },
      DECISION_KEY,
      support,
    );

    expect(built.resume.credits.size).toBe(1);
    expect(built.payments.rows.get(paymentRef)?.state).toBe('REFUNDED');
  });

  it('S3-REF-02 - the RefundRecord carries principal, fee and commission and is unique per payment', async () => {
    const { built, paymentRef, request } = await openRequest({ agentId: agent });
    await built.commissions.create({
      paymentRef,
      agentId: agent,
      baseFeeEgp: '2.50',
      rateBps: 4000,
      amountEgp: '1.00',
      status: 'ACCRUED',
      accruedAt: new Date('2026-12-01T12:05:00Z'),
    });

    await built.service.approveRefund(
      request.refundRequestId,
      { reason: 'verified' },
      DECISION_KEY,
      support,
    );

    expect(built.refunds.rows).toEqual([
      expect.objectContaining({
        paymentRef,
        refundRequestId: request.refundRequestId,
        refundType: 'FULL_REVERSAL',
        principalEgp: '100.00',
        feeEgp: '2.50',
        commissionEgp: '1.00',
        status: 'POSTED',
      }),
    ]);
  });

  it('S3-REF-02 - a full refund writes a linked REVERSED commission row', async () => {
    const { built, paymentRef, request } = await openRequest({ agentId: agent });
    const accrued = await built.commissions.create({
      paymentRef,
      agentId: agent,
      baseFeeEgp: '2.50',
      rateBps: 4000,
      amountEgp: '1.00',
      status: 'ACCRUED',
      accruedAt: new Date('2026-12-01T12:05:00Z'),
    });

    await built.service.approveRefund(
      request.refundRequestId,
      { reason: 'verified' },
      DECISION_KEY,
      support,
    );

    const reversal = built.commissions.rows.find((row) => row.status === 'REVERSED');
    expect(reversal).toBeDefined();
    expect(reversal).toMatchObject({ reversalOfId: accrued.commissionId, agentId: agent });
    expect(reversal!.amountEgp.toFixed(2)).toBe('1.00');
  });

  it('S3-REF-02 - an agent payment without an accrued commission is rejected, not refunded with zero', async () => {
    const { built, paymentRef, request } = await openRequest({ agentId: agent });

    await expect(
      errorCode(
        built.service.approveRefund(
          request.refundRequestId,
          { reason: 'verified' },
          DECISION_KEY,
          support,
        ),
      ),
    ).resolves.toBe('COMMISSION_NOT_ACCRUED');

    expect(built.resume.calls).toEqual([]);
    expect(built.payments.rows.get(paymentRef)?.state).toBe('REFUNDREQUESTED');
    expect(built.refunds.rows).toEqual([]);
  });

  it('S3-REF-02 - T17 commits the request decision, history, audit, outbox and idempotency together', async () => {
    const { built, request } = await openRequest();

    await built.service.approveRefund(
      request.refundRequestId,
      { reason: 'verified' },
      DECISION_KEY,
      support,
    );

    expect(built.history.rows.map((row) => row.transitionEvent)).toEqual([
      'REFUND_REQUESTED',
      'REFUND_APPROVED',
    ]);
    expect(built.audit.entries.map((entry) => entry.action)).toEqual([
      'REFUND_REQUESTED',
      'REFUND_APPROVED',
    ]);
    expect(built.outbox.events.map((event) => event.eventType)).toEqual([
      'refund.requested',
      'payment.refunded',
      'refund.approved',
    ]);
    const decision = [...built.idempotencyRows.rows.values()].find(
      (row) => row.endpoint === 'POST /refunds/{refundRequestId}/approve',
    );
    expect(decision).toMatchObject({ status: 'COMPLETED', responseStatus: 200 });
  });
});

describe('S3-REF-03 - rejectRefund', () => {
  it('S3-REF-03 - SUPPORT rejects an open request and the payment returns to Completed', async () => {
    const { built, paymentRef, request } = await openRequest();

    const view = await built.service.rejectRefund(
      request.refundRequestId,
      { reason: 'no evidence' },
      DECISION_KEY,
      support,
    );

    expect(view).toMatchObject({ status: 'REJECTED', decidedAt: expect.any(String) });
    expect(built.payments.rows.get(paymentRef)?.state).toBe('COMPLETED');
    expect(built.refundRequests.rows[0].status).toBe('REJECTED');
  });

  it('S3-REF-03 - no credit is called', async () => {
    const { built, request } = await openRequest();

    await built.service.rejectRefund(
      request.refundRequestId,
      { reason: 'no evidence' },
      DECISION_KEY,
      support,
    );

    expect(built.resume.calls).toEqual([]);
  });

  it('S3-REF-03 - a decisionId or idempotency replay returns the stored result', async () => {
    const { built, request } = await openRequest();
    const first = await built.service.rejectRefund(
      request.refundRequestId,
      { reason: 'no evidence' },
      DECISION_KEY,
      support,
    );

    const second = await built.service.rejectRefund(
      request.refundRequestId,
      { reason: 'no evidence' },
      DECISION_KEY,
      support,
    );

    expect(second).toEqual(first);
    expect(built.history.rows).toHaveLength(2);
  });

  it('S3-REF-03 - an already decided request is 409', async () => {
    const { built, request } = await openRequest();
    await built.service.rejectRefund(
      request.refundRequestId,
      { reason: 'no evidence' },
      DECISION_KEY,
      support,
    );

    await expect(
      errorCode(
        built.service.rejectRefund(
          request.refundRequestId,
          { reason: 'no evidence' },
          'another-key-12345678',
          support,
        ),
      ),
    ).resolves.toBe('STATE_CONFLICT');
  });

  it('S3-REF-03 - the decision, history, audit, outbox and idempotency commit together', async () => {
    const { built, request } = await openRequest();

    await built.service.rejectRefund(
      request.refundRequestId,
      { reason: 'no evidence' },
      DECISION_KEY,
      support,
    );

    expect(built.history.rows.map((row) => row.transitionEvent)).toEqual([
      'REFUND_REQUESTED',
      'REFUND_REJECTED',
    ]);
    expect(built.audit.entries.map((entry) => entry.action)).toEqual([
      'REFUND_REQUESTED',
      'REFUND_REJECTED',
    ]);
    expect(built.outbox.events.map((event) => event.eventType)).toEqual([
      'refund.requested',
      'refund.rejected',
    ]);
    const decision = [...built.idempotencyRows.rows.values()].find(
      (row) => row.endpoint === 'POST /refunds/{refundRequestId}/reject',
    );
    expect(decision).toMatchObject({ status: 'COMPLETED', responseStatus: 200 });
  });

  it('S3-REF-03 - a rejected request may be requested again inside the window', async () => {
    const { built, paymentRef, request } = await openRequest();
    await built.service.rejectRefund(
      request.refundRequestId,
      { reason: 'no evidence' },
      DECISION_KEY,
      support,
    );

    const again = await built.service.requestRefund(
      paymentRef,
      { reason: REASON },
      'second-request-key-1234',
      actor({ actorId: customer }),
    );

    expect(again).toMatchObject({ status: 'REQUESTED' });
    expect(built.refundRequests.rows).toHaveLength(2);
    expect(built.payments.rows.get(paymentRef)?.state).toBe('REFUNDREQUESTED');
  });

  it('S3-REF-03 - a request with an approval marker cannot be rejected', async () => {
    const { built, paymentRef, request } = await openRequest();
    built.refundRequests.rows[0].approvalId = uuid(777);

    await expect(
      built.service.rejectRefund(
        request.refundRequestId,
        { reason: 'no evidence' },
        DECISION_KEY,
        support,
      ),
    ).rejects.toMatchObject({ status: 409 });

    expect(built.payments.rows.get(paymentRef)?.state).toBe('REFUNDREQUESTED');
    expect(built.refundRequests.rows[0].status).toBe('REQUESTED');
  });
});
