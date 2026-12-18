import { jest } from '@jest/globals';
import { AmountTierLimitFilter } from '../../apps/s4-fraud-risk/src/fraud-checks/amount-tier-limit-filter.service';
import { BlockedAccountFilter } from '../../apps/s4-fraud-risk/src/fraud-checks/blocked-account-filter.service';
import { FraudCheckPipeline } from '../../apps/s4-fraud-risk/src/fraud-checks/fraud-check-pipeline.service';
import { VelocityFilter } from '../../apps/s4-fraud-risk/src/fraud-checks/velocity-filter.service';

const CONTEXT = {
  customerId: '00000000-0000-4000-8000-000000000001',
  subjectType: 'CUSTOMER' as const,
  subjectId: '00000000-0000-4000-8000-000000000001',
  verificationTier: 'BASIC' as const,
  amountEgp: '100.00',
  totalEgp: '102.50',
  paymentRef: 'PL-2026-FRAUD-1',
};

const RULE = {
  limitRuleId: 'lr-1',
  verificationTier: 'BASIC',
  version: 1,
  minPaymentEgp: '5.00',
  maxPaymentEgp: '10000.00',
  singlePaymentCapEgp: '5000.00',
  dailyAllowanceEgp: '5000.00',
  effectiveFrom: new Date('2026-01-01T00:00:00Z'),
  effectiveTo: null,
  createdByStaffId: '00000000-0000-4000-8000-000000000000',
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

describe('S4 - fraud pipeline ordering and short-circuit', () => {
  const build = (blocked: boolean) => {
    const accounts = { isBlocked: jest.fn(async () => blocked) };
    const limits = {
      findEffective: jest.fn(async () => RULE),
      findMaxVersion: jest.fn(),
      create: jest.fn(),
    };
    const allowances = { reserve: jest.fn(async () => true), release: jest.fn() };
    const counter = { hit: jest.fn(async () => 1) };
    const blocks = { findActive: jest.fn(async () => null), createWithAudit: jest.fn() };
    const audit = { record: jest.fn(async () => undefined) };
    const pipeline = new FraudCheckPipeline(
      new BlockedAccountFilter(accounts as never),
      new AmountTierLimitFilter(limits as never, allowances as never),
      new VelocityFilter(counter as never, blocks as never),
      audit as never,
    );
    return { pipeline, accounts, limits, allowances, counter, audit };
  };

  it('rejects a blocked account first and audits without touching later filters', async () => {
    const h = build(true);

    await expect(h.pipeline.check(CONTEXT)).resolves.toMatchObject({
      allowed: false,
      code: 'ACCOUNT_BLOCKED',
    });
    expect(h.limits.findEffective).not.toHaveBeenCalled();
    expect(h.counter.hit).not.toHaveBeenCalled();
    expect(h.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'FRAUD_CHECK_REJECTED', paymentRef: CONTEXT.paymentRef }),
    );
  });

  it('passes when every filter allows', async () => {
    const h = build(false);

    await expect(h.pipeline.check(CONTEXT)).resolves.toEqual({ allowed: true });
    expect(h.allowances.reserve).toHaveBeenCalledTimes(1);
    expect(h.counter.hit).toHaveBeenCalledTimes(1);
    expect(h.audit.record).not.toHaveBeenCalled();
  });

  it('audits a limit rejection', async () => {
    const h = build(false);
    h.allowances.reserve.mockResolvedValueOnce(false);

    await expect(h.pipeline.check(CONTEXT)).resolves.toMatchObject({
      allowed: false,
      code: 'PAYMENT_LIMIT_EXCEEDED',
    });
    expect(h.audit.record).toHaveBeenCalledTimes(1);
  });
});
