import {
  PAYMENT_ANALYTICS_AGGREGATE_TYPE,
  PAYMENT_ANALYTICS_EVENT_TYPE,
  analyticsSnapshot,
} from '../../apps/s3-payment-orchestration/src/payments/domain/payment-analytics-snapshot';
import { PaymentAnalyticsProjector } from '../../apps/s3-payment-orchestration/src/payments/payment-analytics.projector';
import { PaymentTransaction } from '../../apps/s3-payment-orchestration/src/payments/unit-of-work.port';
import {
  MemoryAgentCommissionRepository,
  MemoryOutboxPort,
  MemoryUnitOfWork,
  paymentRow,
  uuid,
} from '../doubles/s3-fakes';

describe('#74 - PaymentAnalytics snapshots', () => {
  it('#74 - a completed payment yields billerId, COMPLETED, count 1 and two-place amounts', () => {
    const payment = paymentRow({
      state: 'COMPLETED',
      amountEgp: '250.00',
      feeEgp: '2.50',
    });

    expect(analyticsSnapshot(payment, '1.00')).toEqual({
      billerId: payment.billerId,
      state: 'COMPLETED',
      paymentCount: 1,
      paymentAmountEgp: '250.00',
      feeEgp: '2.50',
      commissionEgp: '1.00',
    });
  });

  it('#74 - a failed payment yields FAILED with commission 0.00', () => {
    expect(analyticsSnapshot(paymentRow({ state: 'FAILED' }))).toMatchObject({
      state: 'FAILED',
      commissionEgp: '0.00',
    });
  });

  it('#74 - a rejected payment yields REJECTED with commission 0.00', () => {
    expect(analyticsSnapshot(paymentRow({ state: 'REJECTED' }))).toMatchObject({
      state: 'REJECTED',
      commissionEgp: '0.00',
    });
  });

  it('#74 - a non-contributing state yields no snapshot', () => {
    expect(analyticsSnapshot(paymentRow({ state: 'REFUNDREQUESTED' }))).toBeNull();
    expect(analyticsSnapshot(paymentRow({ state: 'UNKNOWN' }))).toBeNull();
  });

  it('#74 - money is always a string with two places', () => {
    const snapshot = analyticsSnapshot(
      paymentRow({ state: 'COMPLETED', amountEgp: '2.5', feeEgp: '0.5' }),
      '1.5',
    );

    expect(snapshot).toMatchObject({
      paymentAmountEgp: '2.50',
      feeEgp: '0.50',
      commissionEgp: '1.50',
    });
    expect(typeof snapshot?.paymentAmountEgp).toBe('string');
  });

  it('#74 - the aggregate is PaymentAnalytics and the event is payment.analytics.recorded', () => {
    expect(PAYMENT_ANALYTICS_AGGREGATE_TYPE).toBe('PaymentAnalytics');
    expect(PAYMENT_ANALYTICS_EVENT_TYPE).toBe('payment.analytics.recorded');
  });
});

describe('#74 - the analytics projector', () => {
  const now = new Date('2026-12-17T12:00:00Z');

  function build() {
    const commissions = new MemoryAgentCommissionRepository();
    const outbox = new MemoryOutboxPort();
    const unitOfWork = new MemoryUnitOfWork();
    return {
      commissions,
      outbox,
      unitOfWork,
      projector: new PaymentAnalyticsProjector(commissions, outbox),
    };
  }

  /** Runs the projector in one fake transaction and commits like the real UoW. */
  async function record(
    h: ReturnType<typeof build>,
    event: Parameters<PaymentAnalyticsProjector['record']>[0],
    payment: Parameters<PaymentAnalyticsProjector['record']>[1],
  ): Promise<PaymentTransaction> {
    let used!: PaymentTransaction;
    await h.unitOfWork.run(async (transaction) => {
      used = transaction;
      await h.projector.record(event, payment, transaction, now);
    });
    return used;
  }

  async function accrue(
    commissions: MemoryAgentCommissionRepository,
    paymentRef: string,
    amountEgp = '1.00',
  ) {
    return commissions.create({
      paymentRef,
      agentId: uuid(3),
      baseFeeEgp: '2.50',
      rateBps: 4000,
      amountEgp,
      status: 'ACCRUED',
      accruedAt: now,
    });
  }

  it('#74 - the projector reads the accrued commission with the transaction', async () => {
    const h = build();
    const payment = paymentRow({ state: 'COMPLETED', agentId: uuid(3) });
    await accrue(h.commissions, payment.paymentRef);

    const transaction = await record(h, 'SUCCESS_CONFIRMED', payment);

    expect(h.commissions.reads).toEqual([{ paymentRef: payment.paymentRef, transaction }]);
    expect(h.outbox.events[0].payload).toMatchObject({ commissionEgp: '1.00' });
  });

  it('#74 - a non-agent completed payment writes commission 0.00', async () => {
    const h = build();
    const payment = paymentRow({ state: 'COMPLETED', agentId: null });

    await record(h, 'SUCCESS_CONFIRMED', payment);

    expect(h.commissions.reads).toEqual([]);
    expect(h.outbox.events[0].payload).toMatchObject({ commissionEgp: '0.00' });
  });

  it('#74 - the projector appends one outbox row with the payment aggregate id', async () => {
    const h = build();
    const payment = paymentRow({
      state: 'COMPLETED',
      agentId: uuid(3),
      amountEgp: '250.00',
      feeEgp: '2.50',
    });
    await accrue(h.commissions, payment.paymentRef);

    await record(h, 'SUCCESS_CONFIRMED', payment);

    expect(h.outbox.events).toEqual([
      {
        eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
        aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
        aggregateId: payment.paymentRef,
        payload: {
          billerId: payment.billerId,
          state: 'COMPLETED',
          paymentCount: 1,
          paymentAmountEgp: '250.00',
          feeEgp: '2.50',
          commissionEgp: '1.00',
        },
        occurredAt: now,
      },
    ]);
  });

  it('#74 - a non-contributing event appends nothing', async () => {
    const h = build();
    const payment = paymentRow({ state: 'COMPLETED' });

    for (const event of [
      'TIMEOUT',
      'NETCO_ENQUEUED',
      'REQUERY_DUE',
      'NO_RESULT_BY_T2',
      'REFUND_REQUESTED',
      'REFUND_APPROVED',
      'REFUND_REJECTED',
    ] as const) {
      await record(h, event, payment);
    }

    expect(h.outbox.events).toEqual([]);
    expect(h.commissions.reads).toEqual([]);
  });
});
