import { jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import { PaymentsService } from '../../apps/s3-payment-orchestration/src/payments/payments.service';
import { PaymentClosedPolicy } from '../../apps/s3-payment-orchestration/src/payments/payment-closed-policy.service';
import { FeeCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-calculator.service';
import { FlatFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/flat-fee-strategy.service';
import { PercentWithFloorStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/percent-with-floor-strategy.service';
import { TieredFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/tiered-fee-strategy.service';
import { ZeroFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/zero-fee-strategy.service';
import { PromotionPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/promotion-policy.service';
import { RoundingPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/rounding-policy.service';
import { QuoteFactory } from '../../apps/s3-payment-orchestration/src/fees-commissions/quote-factory.service';

const CUSTOMER_ID = '00000000-0000-4000-8000-000000000001';
const STAFF_ID = '00000000-0000-4000-8000-000000000099';
const PAYMENT_REF = 'PL-2026-REFUND-1';
const KEY = 'idem-refund-test-1';

describe('S3-REF-01/02/03 - refund lifecycle', () => {
  const makeHarness = (
    options: {
      paymentState?: string;
      refundDeadline?: Date;
      refundStatus?: string | null;
    } = {},
  ) => {
    const rounding = new RoundingPolicy();
    const quoteFactory = new QuoteFactory(
      new FeeCalculator(
        new FlatFeeStrategy(),
        new PercentWithFloorStrategy(rounding),
        new TieredFeeStrategy(),
        new ZeroFeeStrategy(),
        new PromotionPolicy(),
      ),
    );
    const payment = {
      paymentRef: PAYMENT_REF,
      customerId: CUSTOMER_ID,
      agentId: null,
      walletId: 'w-1',
      quoteId: 'q-1',
      billerId: 'b-1',
      serviceId: 's-1',
      amountEgp: '100.00',
      feeEgp: '2.50',
      totalEgp: '102.50',
      currency: 'EGP',
      state: options.paymentState ?? 'COMPLETED',
      stateVersion: 2,
      actorType: 'CUSTOMER',
      actorId: CUSTOMER_ID,
      rejectionReason: null,
      createdAt: new Date('2026-12-10T10:00:00Z'),
      updatedAt: new Date('2026-12-10T10:01:00Z'),
      completedAt: new Date('2026-12-10T10:01:00Z'),
      refundDeadline: options.refundDeadline ?? new Date('2027-01-09T10:01:00Z'),
    };
    const refundRow = {
      refundRequestId: 'r-1',
      paymentRef: PAYMENT_REF,
      requestedByCustomerId: CUSTOMER_ID,
      priorState: 'COMPLETED',
      refundDeadline: payment.refundDeadline,
      reason: 'Duplicate charge',
      status: options.refundStatus === undefined ? null : options.refundStatus,
      approvalId: null,
      decisionId: null,
      approvedByStaffId: null,
      auditId: null,
      requestedAt: new Date('2026-12-11T10:00:00Z'),
      decidedAt: null,
      attempts: 0,
      nextAttemptAt: null,
      lastError: null,
    };

    const history: Array<Record<string, unknown>> = [];
    const audits: Array<Record<string, unknown>> = [];
    const outbox: Array<Record<string, unknown>> = [];
    const paymentRepo = { findByRef: jest.fn(async () => payment) };
    const refunds = {
      findLatestForPayment: jest.fn(async () => (refundRow.status ? refundRow : null)),
      findById: jest.fn(async () => (refundRow.status ? refundRow : null)),
    };
    const resume = { credit: jest.fn(async () => ({ ledgerTransactionId: 'lt-1' })) };
    const tx = {
      claimIdempotency: jest.fn(async () => ({
        claimed: true,
        payloadHashMatches: true,
        record: { status: 'IN_FLIGHT' },
      })),
      completeIdempotency: jest.fn(async () => undefined),
      transitionPayment: jest.fn(async (input: Record<string, unknown>) => {
        Object.assign(payment, {
          state: input.toState,
          stateVersion: Number(payment.stateVersion) + 1,
        });
        return payment;
      }),
      createRefundRequest: jest.fn(async () => ({ ...refundRow, status: 'REQUESTED' })),
      updateRefundRequest: jest.fn(async (_id: string, data: Record<string, unknown>) =>
        Object.assign(refundRow, data),
      ),
      createRefundRecord: jest.fn(async () => undefined),
      reverseCommission: jest.fn(async () => undefined),
      appendHistory: jest.fn(async (h: Record<string, unknown>) => history.push(h)),
      appendAudit: jest.fn(async (a: Record<string, unknown>) => {
        audits.push(a);
        return { auditId: 'a-1' };
      }),
      appendOutbox: jest.fn(async (o: Record<string, unknown>) => outbox.push(o)),
    };
    const runtime = {
      runTx: (work: (t: unknown) => Promise<unknown>) => work(tx),
      payments: paymentRepo,
      refunds,
      resume,
      closedPolicy: new PaymentClosedPolicy(),
    };

    const service = new PaymentsService(
      paymentRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      quoteFactory,
      undefined,
      undefined,
      runtime as never,
    );
    return { service, payment, refundRow, tx, resume, history, audits, outbox };
  };

  it('S3-REF-01 - requests a refund for an owned, open COMPLETED payment', async () => {
    const h = makeHarness();
    const result = (await h.service.requestRefund(
      PAYMENT_REF,
      { reason: 'Duplicate charge' },
      KEY,
      { actorId: CUSTOMER_ID, actorType: 'CUSTOMER' },
    )) as Record<string, unknown>;

    expect(result).toMatchObject({
      refundRequestId: 'r-1',
      status: 'REQUESTED',
      paymentState: 'REFUNDREQUESTED',
    });
    expect(h.tx.createRefundRequest).toHaveBeenCalledTimes(1);
    expect(h.outbox.some((o) => o.eventType === 'refund.requested')).toBe(true);
  });

  it('S3-REF-01 - refuses a refund after the deadline or while one is open', async () => {
    const closed = makeHarness({ refundDeadline: new Date('2025-01-01T00:00:00Z') });
    await expect(
      closed.service.requestRefund(PAYMENT_REF, { reason: 'Late' }, KEY, {
        actorId: CUSTOMER_ID,
        actorType: 'CUSTOMER',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    const open = makeHarness({ refundStatus: 'REQUESTED' });
    await expect(
      open.service.requestRefund(PAYMENT_REF, { reason: 'Again' }, KEY, {
        actorId: CUSTOMER_ID,
        actorType: 'CUSTOMER',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('S3-REF-02 - approves through S2 credit and marks the payment REFUNDED', async () => {
    const h = makeHarness({ paymentState: 'REFUNDREQUESTED', refundStatus: 'REQUESTED' });
    const result = (await h.service.approveRefund('r-1', { reason: 'Verified' }, KEY, {
      actorId: STAFF_ID,
      actorType: 'STAFF',
    })) as Record<string, unknown>;

    expect(h.resume.credit).toHaveBeenCalledWith({
      refundRequestId: 'r-1',
      paymentRef: PAYMENT_REF,
      attempts: 0,
    });
    expect(result).toMatchObject({
      status: 'APPROVED',
      paymentState: 'REFUNDED',
    });
    expect(h.tx.reverseCommission).toHaveBeenCalledWith(PAYMENT_REF);
    expect(h.outbox.some((o) => o.eventType === 'refund.approved')).toBe(true);
  });

  it('S3-REF-03 - rejects back to COMPLETED with no ledger movement', async () => {
    const h = makeHarness({ paymentState: 'REFUNDREQUESTED', refundStatus: 'REQUESTED' });
    const result = (await h.service.rejectRefund('r-1', { reason: 'Insufficient evidence' }, KEY, {
      actorId: STAFF_ID,
      actorType: 'STAFF',
    })) as Record<string, unknown>;

    expect(h.resume.credit).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      status: 'REJECTED',
      paymentState: 'COMPLETED',
    });
    expect(h.outbox.some((o) => o.eventType === 'refund.rejected')).toBe(true);
  });
});
