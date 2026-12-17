import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PaymentClosedPolicy } from '../../apps/s3-payment-orchestration/src/payments/payment-closed-policy.service';
import { PaymentSearchService } from '../../apps/s3-payment-orchestration/src/payments/payment-search-service.service';
import {
  MemoryPaymentRepository,
  MemoryPaymentStateHistoryRepository,
  MemoryRefundRecordRepository,
  MemoryRefundRequestRepository,
  actor,
  buildS3,
  historyRow,
  paymentRow,
  refundRecordRow,
  refundRequestRow,
  uuid,
} from '../doubles/s3-fakes';

const customer = uuid(1);
const otherCustomer = uuid(2);
const agent = uuid(3);
const support = actor({ actorId: uuid(9), actorType: 'STAFF', roles: ['SUPPORT'] });
const now = new Date('2026-12-17T00:00:00.000Z');

function buildDetail() {
  const payments = new MemoryPaymentRepository();
  const history = new MemoryPaymentStateHistoryRepository();
  const refundRequests = new MemoryRefundRequestRepository();
  const refunds = new MemoryRefundRecordRepository();
  const policy = new PaymentClosedPolicy();
  const service = new PaymentSearchService(payments, history, refundRequests, refunds, policy);
  return { payments, history, refundRequests, refunds, policy, service };
}

describe('S3-PAY-04 - payment detail', () => {
  it('S3-PAY-04 - an unknown paymentRef is 404', async () => {
    const { service } = buildDetail();

    await expect(
      service.getDetail('PL-MISSING', actor({ actorId: customer })),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("S3-PAY-04 - another actor's payment is 403", async () => {
    const { payments, service } = buildDetail();
    const payment = await payments.create(paymentRow({ customerId: otherCustomer }));

    await expect(
      service.getDetail(payment.paymentRef, actor({ actorId: customer })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S3-PAY-04 - the owning customer reads the payment', async () => {
    const { payments, service } = buildDetail();
    const payment = await payments.create(paymentRow({ customerId: customer }));

    await expect(
      service.getDetail(payment.paymentRef, actor({ actorId: customer })),
    ).resolves.toMatchObject({ paymentRef: payment.paymentRef });
  });

  it('S3-PAY-04 - the assisting agent reads the payment', async () => {
    const { payments, service } = buildDetail();
    const payment = await payments.create(
      paymentRow({ customerId: otherCustomer, agentId: agent }),
    );

    await expect(
      service.getDetail(payment.paymentRef, actor({ actorId: agent, actorType: 'AGENT' })),
    ).resolves.toMatchObject({ paymentRef: payment.paymentRef });
  });

  it('S3-PAY-04 - SUPPORT reads any payment', async () => {
    const { payments, service } = buildDetail();
    const payment = await payments.create(paymentRow({ customerId: otherCustomer }));

    await expect(service.getDetail(payment.paymentRef, support)).resolves.toMatchObject({
      paymentRef: payment.paymentRef,
    });
  });

  it('S3-PAY-04 - a STAFF actor without SUPPORT is 403', async () => {
    const { payments, service } = buildDetail();
    const payment = await payments.create(paymentRow({ customerId: otherCustomer }));

    await expect(
      service.getDetail(
        payment.paymentRef,
        actor({ actorId: uuid(8), actorType: 'STAFF', roles: ['ADMIN'] }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S3-PAY-04 - the view carries every PaymentView field with money and dates formatted', async () => {
    const { payments, service } = buildDetail();
    const payment = await payments.create(
      paymentRow({
        customerId: customer,
        state: 'UNKNOWN',
        stateVersion: 3,
        createdAt: new Date('2026-12-04T08:00:00.000Z'),
        updatedAt: new Date('2026-12-04T09:00:00.000Z'),
      }),
    );

    const detail = await service.getDetail(payment.paymentRef, actor({ actorId: customer }));

    expect(detail).toMatchObject({
      paymentRef: payment.paymentRef,
      customerId: payment.customerId,
      agentId: null,
      walletId: payment.walletId,
      billerId: payment.billerId,
      serviceId: payment.serviceId,
      amountEgp: '100.00',
      feeEgp: '2.50',
      totalEgp: '102.50',
      state: 'UNKNOWN',
      stateVersion: 3,
      actorType: 'CUSTOMER',
      actorId: payment.actorId,
      rejectionReason: null,
      createdAt: '2026-12-04T08:00:00.000Z',
      updatedAt: '2026-12-04T09:00:00.000Z',
      completedAt: null,
      refundDeadline: null,
      nextAction: 'Awaiting biller confirmation; funds remain held.',
    });
  });

  it('S3-PAY-04 - refundRequest is the open request when one exists', async () => {
    const { payments, refundRequests, service } = buildDetail();
    const payment = await payments.create(paymentRow({ customerId: customer }));
    refundRequests.rows.push(
      refundRequestRow({
        paymentRef: payment.paymentRef,
        status: 'REJECTED',
        requestedAt: new Date('2026-12-10T00:00:00Z'),
      }),
      refundRequestRow({
        paymentRef: payment.paymentRef,
        status: 'REQUESTED',
        requestedAt: new Date('2026-12-09T00:00:00Z'),
      }),
    );

    const detail = await service.getDetail(payment.paymentRef, actor({ actorId: customer }));

    expect(detail.refundRequest).toMatchObject({ status: 'REQUESTED' });
  });

  it('S3-PAY-04 - refundRequest falls back to the latest decided request', async () => {
    const { payments, refundRequests, service } = buildDetail();
    const payment = await payments.create(paymentRow({ customerId: customer }));
    const latest = refundRequestRow({
      paymentRef: payment.paymentRef,
      status: 'REJECTED',
      requestedAt: new Date('2026-12-10T00:00:00Z'),
      decidedAt: new Date('2026-12-11T00:00:00Z'),
    });
    refundRequests.rows.push(
      refundRequestRow({
        paymentRef: payment.paymentRef,
        status: 'APPROVED',
        requestedAt: new Date('2026-12-08T00:00:00Z'),
      }),
      latest,
    );

    const detail = await service.getDetail(payment.paymentRef, actor({ actorId: customer }));

    expect(detail.refundRequest).toMatchObject({
      refundRequestId: latest.refundRequestId,
      status: 'REJECTED',
      decidedAt: latest.decidedAt!.toISOString(),
    });
  });

  it('S3-PAY-04 - refundRequest is null when there is no request', async () => {
    const { payments, service } = buildDetail();
    const payment = await payments.create(paymentRow({ customerId: customer }));

    const detail = await service.getDetail(payment.paymentRef, actor({ actorId: customer }));

    expect(detail.refundRequest).toBeNull();
  });

  it('S3-PAY-04 - history is the full history ordered by occurredAt', async () => {
    const { payments, history, service } = buildDetail();
    const payment = await payments.create(paymentRow({ customerId: customer }));
    history.rows.push(
      historyRow({
        paymentRef: payment.paymentRef,
        fromState: 'FUNDSHELD',
        toState: 'SENTTOBILLER',
        transitionEvent: 'ADAPTER_DISPATCHED',
        occurredAt: new Date('2026-12-04T09:00:00Z'),
      }),
      historyRow({
        paymentRef: payment.paymentRef,
        fromState: null,
        toState: 'INITIATED',
        transitionEvent: 'PAYMENT_ACCEPTED',
        occurredAt: new Date('2026-12-04T08:00:00Z'),
      }),
    );

    const detail = await service.getDetail(payment.paymentRef, actor({ actorId: customer }));

    expect(detail.history.map((row) => row.toState)).toEqual(['INITIATED', 'SENTTOBILLER']);
    expect(detail.history[0].fromState).toBeNull();
  });

  it('S3-PAY-04 - PaymentsService delegates detail to the read service', async () => {
    const built = buildS3();
    const payment = await built.payments.create(paymentRow({ customerId: customer }));

    const detail = await built.service.getPayment(payment.paymentRef, actor({ actorId: customer }));

    expect(detail.paymentRef).toBe(payment.paymentRef);
  });

  it('S3-PAY-04 - a Failed payment is closed only after a posted hold release', async () => {
    const { payments, refunds, service } = buildDetail();
    const payment = await payments.create(paymentRow({ customerId: customer, state: 'FAILED' }));

    const before = await service.getDetail(payment.paymentRef, actor({ actorId: customer }));
    expect(before.closed).toBe(false);

    refunds.rows.push(
      refundRecordRow({
        paymentRef: payment.paymentRef,
        refundType: 'HOLD_RELEASE',
        status: 'POSTED',
      }),
    );
    const after = await service.getDetail(payment.paymentRef, actor({ actorId: customer }));
    expect(after.closed).toBe(true);
  });

  it('S3-PAY-04 - an open refund keeps a mature Completed payment open', async () => {
    const { payments, refundRequests, service } = buildDetail();
    const payment = await payments.create(
      paymentRow({
        customerId: customer,
        state: 'COMPLETED',
        refundDeadline: new Date('2000-01-01T00:00:00Z'),
      }),
    );

    const mature = await service.getDetail(payment.paymentRef, actor({ actorId: customer }));
    expect(mature.closed).toBe(true);

    refundRequests.rows.push(
      refundRequestRow({ paymentRef: payment.paymentRef, status: 'REQUESTED' }),
    );
    const blocked = await service.getDetail(payment.paymentRef, actor({ actorId: customer }));
    expect(blocked.closed).toBe(false);
  });

  it('S3-PAY-04 - a rejected refund does not keep a mature Completed payment open', async () => {
    const { payments, refundRequests, service } = buildDetail();
    const payment = await payments.create(
      paymentRow({
        customerId: customer,
        state: 'COMPLETED',
        refundDeadline: new Date('2000-01-01T00:00:00Z'),
      }),
    );
    refundRequests.rows.push(
      refundRequestRow({ paymentRef: payment.paymentRef, status: 'REJECTED' }),
    );

    const detail = await service.getDetail(payment.paymentRef, actor({ actorId: customer }));

    expect(detail.closed).toBe(true);
  });
});

describe('S3-PAY-04 - closed policy', () => {
  const policy = new PaymentClosedPolicy();
  const noFacts = { hasOpenRefundRequest: false, holdReleasePosted: false };

  it('S3-PAY-04 - a Completed payment before refundDeadline is not closed', () => {
    const payment = paymentRow({
      state: 'COMPLETED',
      refundDeadline: new Date('2026-12-20T00:00:00Z'),
    });

    expect(policy.isClosed(payment, now, noFacts)).toBe(false);
  });

  it('S3-PAY-04 - a Completed payment at exactly refundDeadline is not closed', () => {
    const payment = paymentRow({ state: 'COMPLETED', refundDeadline: now });

    expect(policy.isClosed(payment, now, noFacts)).toBe(false);
  });

  it('S3-PAY-04 - a Completed payment after refundDeadline with no open refund is closed', () => {
    const payment = paymentRow({
      state: 'COMPLETED',
      refundDeadline: new Date('2026-12-16T00:00:00Z'),
    });

    expect(policy.isClosed(payment, now, noFacts)).toBe(true);
  });

  it('S3-PAY-04 - an open refund request keeps a Completed payment open', () => {
    const payment = paymentRow({
      state: 'COMPLETED',
      refundDeadline: new Date('2026-12-16T00:00:00Z'),
    });

    expect(policy.isClosed(payment, now, { ...noFacts, hasOpenRefundRequest: true })).toBe(false);
  });

  it('S3-PAY-04 - a rejected refund request does not keep a Completed payment open', () => {
    const payment = paymentRow({
      state: 'COMPLETED',
      refundDeadline: new Date('2026-12-16T00:00:00Z'),
    });

    expect(policy.isClosed(payment, now, { ...noFacts, hasOpenRefundRequest: false })).toBe(true);
  });

  it('S3-PAY-04 - a Failed payment is closed only when its hold release is posted', () => {
    const payment = paymentRow({ state: 'FAILED' });

    expect(policy.isClosed(payment, now, noFacts)).toBe(false);
    expect(policy.isClosed(payment, now, { ...noFacts, holdReleasePosted: true })).toBe(true);
  });

  it('S3-PAY-04 - Rejected and Refunded are closed; RefundRequested is not', () => {
    expect(policy.isClosed(paymentRow({ state: 'REJECTED' }), now, noFacts)).toBe(true);
    expect(policy.isClosed(paymentRow({ state: 'REFUNDED' }), now, noFacts)).toBe(true);
    expect(policy.isClosed(paymentRow({ state: 'REFUNDREQUESTED' }), now, noFacts)).toBe(false);
  });
});
