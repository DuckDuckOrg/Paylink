import { jest } from '@jest/globals';
import { HttpException } from '@nestjs/common';
import { payloadHash } from '../../apps/s3-payment-orchestration/src/payments/domain/payload-hash';
import { BillerIntegrationError } from '../../apps/s3-payment-orchestration/src/payments/ports/biller-integration-port.port';
import { actor, buildS3, uuid } from '../doubles/s3-fakes';

const BILLER = uuid(10);
const SERVICE = uuid(11);
const CUSTOMER = uuid(1);
const AGENT = uuid(3);
const KEY = 'key-12345678';

async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const response = (error as HttpException).getResponse() as { code?: string };
    return response?.code ?? 'NO_CODE';
  }
  throw new Error('expected the call to reject');
}

async function arrange(
  options: {
    actorType?: 'CUSTOMER' | 'AGENT';
    amountEgp?: string;
    feeEgp?: string;
    expiresInMs?: number;
    ownerId?: string;
  } = {},
) {
  const trace: string[] = [];
  const s3 = buildS3({ trace });
  const now = new Date('2026-12-17T12:00:00Z');
  s3.catalog.add({ serviceId: SERVICE, billerId: BILLER });

  const amountEgp = options.amountEgp ?? '100.00';
  const feeEgp = options.feeEgp ?? '2.50';
  const principal =
    options.actorType === 'AGENT'
      ? actor({ actorId: AGENT, actorType: 'AGENT' })
      : actor({ actorId: CUSTOMER, actorType: 'CUSTOMER' });

  const request = {
    quoteId: undefined as unknown as string,
    billerFields: [{ fieldName: 'meter', value: 'ELC-1' }],
    ...(options.actorType === 'AGENT' ? { customerId: CUSTOMER } : {}),
  };

  const quote = await s3.quoteRows.create({
    customerId: options.ownerId ?? (options.actorType === 'AGENT' ? AGENT : CUSTOMER),
    billerServiceId: SERVICE,
    feeRuleId: uuid(100),
    feeRuleVersion: 1,
    amountEgp,
    feeEgp,
    totalEgp: (Number(amountEgp) + Number(feeEgp)).toFixed(2),
    currency: 'EGP',
    payloadHash: payloadHash({
      billerId: BILLER,
      serviceId: SERVICE,
      fields: request.billerFields,
      amountEgp,
    }),
    createdAt: now,
    expiresAt: new Date(now.getTime() + (options.expiresInMs ?? 5 * 60 * 1000)),
  });
  request.quoteId = quote.quoteId;

  return { s3, quote, request, principal, trace, now };
}

function pay(context: Awaited<ReturnType<typeof arrange>>, request = context.request) {
  return context.s3.service.payBill(request, KEY, context.principal);
}

function paymentOf(context: Awaited<ReturnType<typeof arrange>>) {
  return [...context.s3.payments.rows.values()][0];
}

describe('S3-PAY-03 - payBill', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-17T12:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  it('S3-PAY-03 - commits payment, history, audit, outbox, quote consumption and idempotency together', async () => {
    const context = await arrange();

    const view = await pay(context);

    expect(view.state).toBe('COMPLETED');
    const payment = paymentOf(context);
    expect(payment).toMatchObject({ state: 'COMPLETED', stateVersion: 3 });
    expect(context.s3.history.rows.map((row) => row.toState)).toEqual([
      'INITIATED',
      'FUNDSHELD',
      'SENTTOBILLER',
      'COMPLETED',
    ]);
    expect(context.s3.audit.entries.map((entry) => entry.action)).toEqual([
      'PAYMENT_INITIATED',
      'PAYMENT_FUNDS_HELD',
      'PAYMENT_DISPATCHED',
      'PAYMENT_COMPLETED',
    ]);
    expect(context.s3.outbox.events.map((event) => event.eventType)).toEqual([
      'payment.initiated',
      'payment.funds_held',
      'payment.sent_to_biller',
      'payment.completed',
      'payment.analytics.recorded',
    ]);
    expect(
      context.s3.outbox.events.find((event) => event.eventType === 'payment.completed')!.payload,
    ).toMatchObject({
      paymentRef: view.paymentRef,
      state: 'COMPLETED',
      customerId: view.customerId,
    });
    expect(context.quote.consumedAt).toBeInstanceOf(Date);
    const record = [...context.s3.idempotencyRows.rows.values()][0];
    expect(record).toMatchObject({
      status: 'COMPLETED',
      responseStatus: 201,
      paymentRef: view.paymentRef,
    });
  });

  it('S3-PAY-03 - an expired quote is 422 QUOTE_EXPIRED and writes no hold', async () => {
    const context = await arrange({ expiresInMs: 0 });

    await expect(errorCode(pay(context))).resolves.toBe('QUOTE_EXPIRED');
    expect(context.s3.payments.rows.size).toBe(0);
    expect(context.s3.ledger.holdCount).toBe(0);
  });

  it('S3-PAY-03 - the quote boundary at expires_at is expired', async () => {
    const context = await arrange({ expiresInMs: 1 });
    jest.setSystemTime(new Date('2026-12-17T12:00:00.001Z'));

    await expect(errorCode(pay(context))).resolves.toBe('QUOTE_EXPIRED');
  });

  it('S3-PAY-03 - a consumed quote without a payment is 409 STATE_CONFLICT', async () => {
    const context = await arrange();
    context.quote.consumedAt = new Date();

    await expect(errorCode(pay(context))).resolves.toBe('STATE_CONFLICT');
    expect(context.s3.ledger.holdCount).toBe(0);
    // A 409 may belong to another in-flight request with the same key; it must
    // not complete the shared record with the loser's error.
    const record = [...context.s3.idempotencyRows.rows.values()][0];
    expect(record).toMatchObject({ status: 'IN_FLIGHT', responseStatus: null });
  });

  it('S3-PAY-03 - a consumed quote of another actor is never resumed', async () => {
    const context = await arrange();
    await pay(context);

    const other = actor({ actorId: uuid(9), actorType: 'CUSTOMER' });
    await expect(
      context.s3.service.payBill(context.request, 'key-other-123', other),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'FORBIDDEN' }),
    });
  });

  it('S3-PAY-03 - a retry after a lost T5 commit settles the stored step and completes', async () => {
    const context = await arrange();
    const paymentRef = 'PL-RECOVER-1';
    await context.s3.payments.create({
      paymentRef,
      customerId: CUSTOMER,
      walletId: uuid(20),
      billerId: BILLER,
      serviceId: SERVICE,
      quoteId: context.quote.quoteId,
      amountEgp: '100.00',
      feeEgp: '2.50',
      totalEgp: '102.50',
      currency: 'EGP',
      state: 'SENTTOBILLER',
      stateVersion: 2,
      actorType: 'CUSTOMER',
      actorId: CUSTOMER,
    });
    context.quote.consumedAt = new Date();

    const settle = await context.s3.sagas.start('payment_settle', paymentRef, [
      { step: 'settle_funds', compensation: 'reverse_settle' },
    ]);
    await context.s3.sagas.setStatus(settle.sagaId, 'COMPLETED');

    const claim = await context.s3.idempotency.claim({
      actorType: context.principal.actorType,
      actorId: context.principal.actorId,
      endpoint: 'POST /payments',
      key: KEY,
      hash: payloadHash({
        actorType: context.principal.actorType,
        actorId: context.principal.actorId,
        endpoint: 'POST /payments',
        quoteId: context.request.quoteId,
        billerFields: context.request.billerFields,
      }),
      now: context.now,
      retentionUntil: new Date('2033-01-01'),
    });
    if (claim.kind !== 'PROCEED') throw new Error('expected a claim');
    await context.s3.idempotency.attachPayment(claim.record, paymentRef);

    const view = await pay(context);

    expect(view.state).toBe('COMPLETED');
    expect(context.s3.ledger.settleCount).toBe(0);
    expect([...context.s3.payments.rows.values()][0]).toMatchObject({
      paymentRef,
      state: 'COMPLETED',
      stateVersion: 3,
    });
  });

  it('S3-PAY-03 - an agent payment requires customerId', async () => {
    const context = await arrange({ actorType: 'AGENT' });
    const { customerId: _ignored, ...withoutCustomer } = context.request;

    await expect(errorCode(pay(context, withoutCustomer))).resolves.toBe('VALIDATION_ERROR');
    expect(context.s3.payments.rows.size).toBe(0);
  });

  it('S3-PAY-03 - a customerId supplied by a customer is ignored', async () => {
    const context = await arrange();
    const view = await pay(context, { ...context.request, customerId: uuid(99) });

    expect(view.customerId).toBe(CUSTOMER);
    expect(paymentOf(context).customerId).toBe(CUSTOMER);
  });

  it('S3-PAY-03 - a quote owned by another actor is 403', async () => {
    const context = await arrange({ ownerId: uuid(88) });

    await expect(errorCode(pay(context))).resolves.toBe('FORBIDDEN');
    expect(context.s3.ledger.holdCount).toBe(0);
  });

  it('S3-PAY-03 - mismatched biller fields are 422 QUOTE_MISMATCH before hold', async () => {
    const context = await arrange();

    await expect(
      errorCode(
        pay(context, {
          ...context.request,
          billerFields: [{ fieldName: 'meter', value: 'OTHER' }],
        }),
      ),
    ).resolves.toBe('QUOTE_MISMATCH');
    expect(context.s3.ledger.holdCount).toBe(0);
    expect(context.s3.payments.rows.size).toBe(0);
  });

  it.each(['4.99', '10000.01'])(
    'S3-PAY-03 - a bill amount of %s is rejected before the hold',
    async (amount) => {
      const context = await arrange({ amountEgp: amount, feeEgp: '1.00' });

      await expect(errorCode(pay(context))).resolves.toBe('AMOUNT_OUT_OF_RANGE');
      expect(context.s3.ledger.holdCount).toBe(0);
      expect(context.s3.payments.rows.size).toBe(0);
    },
  );

  it('S3-PAY-03 - a manual block rejects with ACCOUNT_BLOCKED and moves no funds', async () => {
    const context = await arrange();
    context.s3.manual.blocked = true;

    await expect(errorCode(pay(context))).resolves.toBe('ACCOUNT_BLOCKED');
    expect(context.s3.ledger.holdCount).toBe(0);
    expect(paymentOf(context).state).toBe('REJECTED');
  });

  it('S3-PAY-03 - a ledger outage returns 503 S2_UNAVAILABLE and does not reject the payment', async () => {
    const context = await arrange();
    context.s3.ledger.timeoutHoldBeforeCommit = true;

    await expect(pay(context)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'S2_UNAVAILABLE' }),
    });
    const payment = paymentOf(context);
    expect(payment.state).toBe('INITIATED');
    expect((await context.s3.sagas.find('payment_hold', payment.paymentRef))?.status).toBe(
      'UNKNOWN',
    );
  });

  it('S3-PAY-03 - a velocity block rejects with ACCOUNT_BLOCKED', async () => {
    const context = await arrange();
    context.s3.velocity.blocked = true;

    await expect(errorCode(pay(context))).resolves.toBe('ACCOUNT_BLOCKED');
    expect(context.s3.ledger.holdCount).toBe(0);
  });

  it('S3-PAY-03 - a fraud decision rejects with its reason code', async () => {
    const context = await arrange();
    context.s3.fraud.decision = {
      allowed: false,
      reasonCode: 'PAYMENT_LIMIT_EXCEEDED',
      reason: 'daily allowance exceeded',
    };

    await expect(errorCode(pay(context))).resolves.toBe('PAYMENT_LIMIT_EXCEEDED');
    expect(context.s3.ledger.holdCount).toBe(0);
  });

  it('S3-PAY-03 - a rejection commits Rejected with history, audit and outbox and no ledger line', async () => {
    const context = await arrange();
    context.s3.manual.blocked = true;

    await errorCode(pay(context));

    expect(paymentOf(context).state).toBe('REJECTED');
    expect(context.s3.history.rows.map((row) => row.toState)).toEqual(['INITIATED', 'REJECTED']);
    expect(context.s3.audit.entries.map((entry) => entry.action)).toContain('PAYMENT_REJECTED');
    expect(context.s3.outbox.events.map((event) => event.eventType)).toContain('payment.rejected');
    expect(context.s3.ledger.holdCount).toBe(0);
  });

  it('S3-PAY-03 - holds the quoted total before the biller call', async () => {
    const context = await arrange();
    await pay(context);

    expect(context.trace.indexOf('ledger:hold')).toBeGreaterThanOrEqual(0);
    expect(context.trace.indexOf('ledger:hold')).toBeLessThan(context.trace.indexOf('biller:pay'));
  });

  it('S3-PAY-03 - an insufficient-funds refusal rejects the payment', async () => {
    const context = await arrange();
    context.s3.ledger.refuseHold = true;

    await expect(errorCode(pay(context))).resolves.toBe('INSUFFICIENT_FUNDS');
    expect(paymentOf(context).state).toBe('REJECTED');
  });

  it('S3-PAY-03 - a failed hold runs no release when nothing was held', async () => {
    const context = await arrange();
    context.s3.ledger.refuseHold = true;

    await errorCode(pay(context));
    expect(context.s3.ledger.releaseCount).toBe(0);
  });

  it('S3-PAY-03 - a timeout reads the step and adopts a committed hold', async () => {
    const context = await arrange();
    context.s3.ledger.timeoutHoldAfterCommit = true;

    const view = await pay(context);

    expect(view.state).toBe('COMPLETED');
    expect(context.s3.ledger.holdCount).toBe(1);
  });

  it('S3-PAY-03 - a timeout with no committed hold keeps saga UNKNOWN and returns 503', async () => {
    const context = await arrange();
    context.s3.ledger.timeoutHoldBeforeCommit = true;

    await expect(pay(context)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'S2_UNAVAILABLE' }),
    });
    expect(paymentOf(context).state).toBe('INITIATED');
  });

  it('S3-PAY-03 - an explicit refusal releases the hold then fails', async () => {
    const context = await arrange();
    context.s3.biller.paymentResult = { outcome: 'REFUSED', code: 'DECLINED' };

    const view = await pay(context);

    expect(view.state).toBe('FAILED');
    expect(context.s3.ledger.releaseCount).toBe(1);
    expect(context.s3.refunds.rows).toHaveLength(1);
    expect(context.s3.refunds.rows[0]).toMatchObject({ refundType: 'HOLD_RELEASE' });
  });

  it('S3-PAY-03 - a live timeout becomes Unknown and keeps the hold', async () => {
    const context = await arrange();
    context.s3.biller.payError = new BillerIntegrationError('TIMEOUT', 'no answer');

    const view = await pay(context);

    expect(view.state).toBe('UNKNOWN');
    expect(context.s3.ledger.holdCount).toBe(1);
    expect(context.s3.ledger.releaseCount).toBe(0);
    expect(context.s3.retries.rows).toEqual([
      expect.objectContaining({ retryKind: 'TIMEOUT_REQUERY', status: 'PENDING' }),
    ]);
  });

  it('S3-PAY-03 - a NetCo payment becomes PendingBatch and keeps the hold', async () => {
    const context = await arrange();
    context.s3.catalog.services.get(SERVICE)!.batchOnly = true;

    const view = await pay(context);

    expect(view.state).toBe('PENDINGBATCH');
    expect(context.s3.ledger.holdCount).toBe(1);
    expect(context.s3.ledger.releaseCount).toBe(0);
    expect(context.s3.retries.rows).toEqual([
      expect.objectContaining({ retryKind: 'BATCH_RESULT' }),
    ]);
  });

  it('S3-PAY-03 - a settle failure leaves the payment SentToBiller, never Completed', async () => {
    const context = await arrange();
    context.s3.ledger.refuseSettle = true;

    await expect(pay(context)).rejects.toThrow();
    expect(paymentOf(context).state).toBe('SENTTOBILLER');
  });

  it('S3-PAY-03 - a release failure leaves the payment SentToBiller, never Failed', async () => {
    const context = await arrange();
    context.s3.biller.paymentResult = { outcome: 'REFUSED' };
    context.s3.ledger.refuseRelease = true;

    const view = await pay(context);

    expect(view.state).toBe('SENTTOBILLER');
    expect(paymentOf(context).state).toBe('SENTTOBILLER');
  });

  it('S3-PAY-03 - a dispatch abort before send follows T19', async () => {
    const context = await arrange();
    context.s3.biller.dispatchableError = new BillerIntegrationError(
      'NOT_DISPATCHED',
      'breaker open',
    );

    const view = await pay(context);

    expect(view.state).toBe('FAILED');
    expect(context.s3.ledger.releaseCount).toBe(1);
    expect(context.s3.refunds.rows[0]).toMatchObject({ refundType: 'HOLD_RELEASE' });
    expect(context.s3.biller.payCalls).toEqual([]);
  });

  it('S3-PAY-03 - a retry with the same key returns the stored 201 body and holds once', async () => {
    const context = await arrange();
    const first = await pay(context);
    const second = await pay(context);

    expect(second).toEqual(first);
    expect(context.s3.ledger.holdCount).toBe(1);
    expect(context.s3.payments.rows.size).toBe(1);
  });

  it('S3-PAY-03 - a retry with a different payload returns 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const context = await arrange();
    await pay(context);

    await expect(
      errorCode(
        context.s3.service.payBill(
          { ...context.request, billerFields: [{ fieldName: 'meter', value: 'OTHER' }] },
          KEY,
          context.principal,
        ),
      ),
    ).resolves.toBe('IDEMPOTENCY_KEY_REUSED');
    expect(context.s3.ledger.holdCount).toBe(1);
  });

  it('S3-PAY-03 - an agent payment accrues 40% of the fee as commission', async () => {
    const context = await arrange({ actorType: 'AGENT' });

    await pay(context);

    expect(context.s3.commissions.rows).toHaveLength(1);
    expect(context.s3.commissions.rows[0]).toMatchObject({
      agentId: AGENT,
      status: 'ACCRUED',
      rateBps: 4000,
    });
    expect(context.s3.commissions.rows[0].amountEgp.toFixed(2)).toBe('1.00');
  });

  const analytics = (context: Awaited<ReturnType<typeof arrange>>) =>
    context.s3.outbox.events.filter((event) => event.eventType === 'payment.analytics.recorded');

  it('#74 - a completed payment writes payment.analytics.recorded after payment.completed', async () => {
    const context = await arrange();

    await pay(context);

    const types = context.s3.outbox.events.map((event) => event.eventType);
    expect(types.slice(-2)).toEqual(['payment.completed', 'payment.analytics.recorded']);
    expect(analytics(context)).toEqual([
      expect.objectContaining({
        aggregateType: 'PaymentAnalytics',
        aggregateId: paymentOf(context).paymentRef,
        payload: expect.objectContaining({
          state: 'COMPLETED',
          paymentCount: 1,
          paymentAmountEgp: '100.00',
          feeEgp: '2.50',
          commissionEgp: '0.00',
        }),
      }),
    ]);
  });

  it('#74 - an agent payment snapshot carries the accrued commission', async () => {
    const context = await arrange({ actorType: 'AGENT' });

    await pay(context);

    expect(analytics(context)[0].payload).toMatchObject({
      state: 'COMPLETED',
      commissionEgp: '1.00',
    });
  });

  it('#74 - a rejected payment writes one analytics row', async () => {
    const context = await arrange();
    context.s3.manual.blocked = true;

    await errorCode(pay(context));

    expect(analytics(context)).toEqual([
      expect.objectContaining({
        aggregateId: paymentOf(context).paymentRef,
        payload: expect.objectContaining({ state: 'REJECTED', commissionEgp: '0.00' }),
      }),
    ]);
  });

  it('#74 - a failed payment writes one analytics row', async () => {
    const context = await arrange();
    context.s3.biller.paymentResult = { outcome: 'REFUSED', code: 'DECLINED' };

    await pay(context);

    expect(analytics(context)).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ state: 'FAILED', commissionEgp: '0.00' }),
      }),
    ]);
  });

  it('#74 - UNKNOWN and PENDINGBATCH write no analytics row', async () => {
    const unknown = await arrange();
    unknown.s3.biller.payError = new BillerIntegrationError('TIMEOUT', 'no answer');
    await pay(unknown);
    expect(analytics(unknown)).toEqual([]);

    const batch = await arrange();
    batch.s3.catalog.services.get(SERVICE)!.batchOnly = true;
    await pay(batch);
    expect(analytics(batch)).toEqual([]);
  });
});
