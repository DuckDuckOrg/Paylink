import { jest } from '@jest/globals';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PaymentsService } from '../../apps/s3-payment-orchestration/src/payments/payments.service';
import { FeeCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-calculator.service';
import { FlatFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/flat-fee-strategy.service';
import { PercentWithFloorStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/percent-with-floor-strategy.service';
import { TieredFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/tiered-fee-strategy.service';
import { ZeroFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/zero-fee-strategy.service';
import { PromotionPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/promotion-policy.service';
import { RoundingPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/rounding-policy.service';
import { QuoteFactory } from '../../apps/s3-payment-orchestration/src/fees-commissions/quote-factory.service';
import { CommissionCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/commission-calculator.service';
import { createTestPayBillRuntime } from '../../apps/s3-payment-orchestration/src/payments/pay-bill.service';

const SUPPORT_ID = '00000000-0000-4000-8000-000000000099';
const CUSTOMER_ID = '00000000-0000-4000-8000-000000000001';
const WALLET_ID = '7f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e55';
const BILLER_ID = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';
const SERVICE_ID = '4f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e22';

describe('S3-UNKNOWN-01 - resolveUnknownPayment', () => {
  const makeHarness = (
    overrides: {
      state?: string;
      holdStatus?: 'ACTIVE' | 'SETTLED' | 'RELEASED';
      missing?: boolean;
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
    const commissionCalculator = new CommissionCalculator(rounding);
    const payment = {
      paymentRef: 'PL-2026-UNK-1',
      customerId: CUSTOMER_ID,
      agentId: null,
      walletId: WALLET_ID,
      quoteId: 'q-1',
      billerId: BILLER_ID,
      serviceId: SERVICE_ID,
      amountEgp: '350.00',
      feeEgp: '2.50',
      totalEgp: '352.50',
      currency: 'EGP',
      state: overrides.state ?? 'UNKNOWN',
      stateVersion: 3,
      actorType: 'CUSTOMER',
      actorId: CUSTOMER_ID,
      rejectionReason: 'ElectroCo timeout',
      createdAt: new Date('2026-12-18T10:00:00Z'),
      updatedAt: new Date('2026-12-18T10:00:10Z'),
      completedAt: null,
      refundDeadline: null,
    };

    const history: Array<Record<string, unknown>> = [];
    const audits: Array<Record<string, unknown>> = [];
    const outbox: Array<Record<string, unknown>> = [];
    const refundRecords: Array<Record<string, unknown>> = [];

    const paymentRepo = {
      findByRef: jest.fn(async () => (overrides.missing ? null : payment)),
    };
    const ledger = {
      getHoldStatus: jest.fn(async () => ({
        holdId: 'hold-1',
        paymentRef: payment.paymentRef,
        status: overrides.holdStatus ?? 'ACTIVE',
        amountEgp: '352.50',
      })),
      settleHold: jest.fn(async () => ({ settlementId: 's-1', ledgerTransactionId: 'lt-s-1' })),
      releaseHold: jest.fn(async () => ({ releaseId: 'r-1', ledgerTransactionId: 'lt-r-1' })),
    };
    const fraud = {
      releaseAllowance: jest.fn(async () => undefined),
    };
    const txContext = {
      transitionPayment: jest.fn(async (input: Record<string, unknown>) => {
        Object.assign(payment, {
          state: input.toState,
          stateVersion: Number(payment.stateVersion) + 1,
          completedAt: input.completedAt ?? payment.completedAt,
          refundDeadline: input.refundDeadline ?? payment.refundDeadline,
          rejectionReason: input.rejectionReason ?? payment.rejectionReason,
        });
        return payment;
      }),
      appendHistory: jest.fn(async (h: Record<string, unknown>) => history.push(h)),
      appendAudit: jest.fn(async (a: Record<string, unknown>) => audits.push(a)),
      appendOutbox: jest.fn(async (o: Record<string, unknown>) => outbox.push(o)),
      createRefundRecord: jest.fn(async (rr: Record<string, unknown>) => refundRecords.push(rr)),
      createCommission: jest.fn(async () => undefined),
      markRetriesDone: jest.fn(async () => undefined),
    };

    const service = new PaymentsService(
      paymentRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      quoteFactory,
      createTestPayBillRuntime({
        tx: txContext as never,
        catalog: {} as never,
        integration: {} as never,
        feeRules: {} as never,
        quotes: {} as never,
        ledger: ledger as never,
        fraud: fraud as never,
        manualBlock: {} as never,
        velocityBlock: {} as never,
        commissionCalculator,
        sagaRepo: {} as never,
      }),
    );

    return { service, payment, ledger, fraud, history, audits, outbox, refundRecords };
  };

  it('S3-UNKNOWN-01 - settles active hold and resolves UNKNOWN -> COMPLETED with evidence', async () => {
    const h = makeHarness({ state: 'UNKNOWN', holdStatus: 'ACTIVE' });

    const view = await h.service.resolveUnknownPayment(
      'PL-2026-UNK-1',
      { outcome: 'COMPLETED', evidence: 'ElectroCo portal confirmed payment ELC-991.' },
      { actorId: SUPPORT_ID, actorType: 'STAFF', roles: ['SUPPORT'] },
    );

    expect(view.state).toBe('COMPLETED');
    expect(view.refundDeadline).toBeTruthy();
    expect(h.ledger.getHoldStatus).toHaveBeenCalledWith('PL-2026-UNK-1');
    expect(h.ledger.settleHold).toHaveBeenCalledTimes(1);
    expect(h.audits[0]).toMatchObject({
      action: 'UNKNOWN_RESOLVED_COMPLETED',
      reason: 'ElectroCo portal confirmed payment ELC-991.',
    });
    expect(h.outbox.some((o) => o.aggregateType === 'PaymentResult')).toBe(true);
  });

  it('S3-UNKNOWN-01 - releases active hold and resolves UNKNOWN -> FAILED with HOLD_RELEASE', async () => {
    const h = makeHarness({ state: 'UNKNOWN', holdStatus: 'ACTIVE' });

    const view = await h.service.resolveUnknownPayment(
      'PL-2026-UNK-1',
      { outcome: 'FAILED', evidence: 'Biller confirmed no transaction exists.' },
      { actorId: SUPPORT_ID, actorType: 'STAFF', roles: ['SUPPORT'] },
    );

    expect(view.state).toBe('FAILED');
    expect(h.ledger.releaseHold).toHaveBeenCalledTimes(1);
    expect(h.fraud.releaseAllowance).toHaveBeenCalledTimes(1);
    expect(h.refundRecords).toHaveLength(1);
    expect(h.refundRecords[0]).toMatchObject({ refundType: 'HOLD_RELEASE', status: 'POSTED' });
  });

  it('S3-UNKNOWN-01 - refuses resolving COMPLETED when ledger hold is already RELEASED (409)', async () => {
    const h = makeHarness({ state: 'UNKNOWN', holdStatus: 'RELEASED' });

    await expect(
      h.service.resolveUnknownPayment(
        'PL-2026-UNK-1',
        { outcome: 'COMPLETED', evidence: 'Claimed success' },
        { actorId: SUPPORT_ID, actorType: 'STAFF', roles: ['SUPPORT'] },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('S3-UNKNOWN-01 - rejects non-UNKNOWN payments (409), missing payments (404), and non-support actors (403)', async () => {
    const completed = makeHarness({ state: 'COMPLETED' });
    await expect(
      completed.service.resolveUnknownPayment(
        'PL-2026-UNK-1',
        { outcome: 'FAILED', evidence: 'Too late' },
        { actorId: SUPPORT_ID, actorType: 'STAFF', roles: ['SUPPORT'] },
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    const missing = makeHarness({ missing: true });
    await expect(
      missing.service.resolveUnknownPayment(
        'PL-NOPE',
        { outcome: 'FAILED', evidence: 'Not found' },
        { actorId: SUPPORT_ID, actorType: 'STAFF', roles: ['SUPPORT'] },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    const cust = makeHarness();
    await expect(
      cust.service.resolveUnknownPayment(
        'PL-2026-UNK-1',
        { outcome: 'FAILED', evidence: 'Customer try' },
        { actorId: CUSTOMER_ID, actorType: 'CUSTOMER' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
