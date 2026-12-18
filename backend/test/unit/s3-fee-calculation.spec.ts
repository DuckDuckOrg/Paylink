import { FeeCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-calculator.service';
import { FlatFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/flat-fee-strategy.service';
import { PercentWithFloorStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/percent-with-floor-strategy.service';
import { TieredFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/tiered-fee-strategy.service';
import { ZeroFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/zero-fee-strategy.service';
import { PromotionPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/promotion-policy.service';
import { RoundingPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/rounding-policy.service';
import { CommissionCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/commission-calculator.service';

const baseRule = (overrides: Record<string, unknown> = {}) => ({
  feeRuleId: 'rule-1',
  billerId: 'biller-1',
  version: 1,
  formulaType: 'FLAT' as const,
  flatAmountEgp: '2.50',
  rateBps: null,
  minFeeEgp: null,
  maxFeeEgp: null,
  tierThresholdEgp: null,
  effectiveFrom: new Date('2026-12-01T00:00:00Z'),
  effectiveTo: null,
  createdByStaffId: 'staff-1',
  ...overrides,
});

describe('S3-PAY-01 - Fee calculation strategies and commission', () => {
  const rounding = new RoundingPolicy();
  const flat = new FlatFeeStrategy();
  const percent = new PercentWithFloorStrategy(rounding);
  const tiered = new TieredFeeStrategy();
  const zero = new ZeroFeeStrategy();
  const promoPolicy = new PromotionPolicy();
  const calculator = new FeeCalculator(flat, percent, tiered, zero, promoPolicy);
  const commission = new CommissionCalculator(rounding);

  it('S3-PAY-01 - computes FLAT fee (ElectroCo / AquaCo 2.50 EGP)', () => {
    const result = calculator.calculate({
      amountEgp: '350.00',
      rule: baseRule({ formulaType: 'FLAT', flatAmountEgp: '2.50' }),
      promotion: null,
      now: new Date('2026-12-18T10:00:00Z'),
    });

    expect(result).toEqual({
      amountEgp: '350.00',
      feeEgp: '2.50',
      totalEgp: '352.50',
      feeRuleId: 'rule-1',
      feeRuleVersion: 1,
      promotionId: null,
    });
  });

  it('S3-PAY-01 - computes PERCENT_WITH_FLOOR with half-up rounding and floor boundary', () => {
    const rule = baseRule({
      formulaType: 'PERCENT_WITH_FLOOR',
      flatAmountEgp: null,
      rateBps: 150,
      minFeeEgp: '1.00',
    });

    expect(
      calculator.calculate({
        amountEgp: '50.00',
        rule,
        promotion: null,
        now: new Date('2026-12-18T10:00:00Z'),
      }).feeEgp,
    ).toBe('1.00');

    expect(
      calculator.calculate({
        amountEgp: '67.00',
        rule,
        promotion: null,
        now: new Date('2026-12-18T10:00:00Z'),
      }).feeEgp,
    ).toBe('1.01');

    expect(
      calculator.calculate({
        amountEgp: '100.00',
        rule,
        promotion: null,
        now: new Date('2026-12-18T10:00:00Z'),
      }).feeEgp,
    ).toBe('1.50');
  });

  it('S3-PAY-01 - computes TIERED fee at 200.00 and 200.01 boundary (NetCo)', () => {
    const rule = baseRule({
      formulaType: 'TIERED',
      tierThresholdEgp: '200.00',
      flatAmountEgp: '2.00',
      maxFeeEgp: '4.00',
    });

    expect(
      calculator.calculate({
        amountEgp: '200.00',
        rule,
        promotion: null,
        now: new Date('2026-12-18T10:00:00Z'),
      }).feeEgp,
    ).toBe('2.00');

    expect(
      calculator.calculate({
        amountEgp: '200.01',
        rule,
        promotion: null,
        now: new Date('2026-12-18T10:00:00Z'),
      }).feeEgp,
    ).toBe('4.00');
  });

  it('S3-PAY-01 - applies active promotion override and ignores inactive promotions', () => {
    const now = new Date('2026-12-18T10:00:00Z');
    const result = calculator.calculate({
      amountEgp: '200.00',
      rule: baseRule({ formulaType: 'FLAT', flatAmountEgp: '2.50' }),
      promotion: {
        promotionId: 'promo-1',
        billerId: 'biller-1',
        name: 'Zero Fee',
        startsAt: new Date('2026-12-18T00:00:00Z'),
        endsAt: new Date('2026-12-19T00:00:00Z'),
        feeOverrideEgp: '0.00',
        status: 'ACTIVE',
        createdByStaffId: 'staff-1',
      },
      now,
    });

    expect(result.feeEgp).toBe('0.00');
    expect(result.totalEgp).toBe('200.00');
    expect(result.promotionId).toBe('promo-1');

    const disabledResult = calculator.calculate({
      amountEgp: '200.00',
      rule: baseRule({ formulaType: 'FLAT', flatAmountEgp: '2.50' }),
      promotion: {
        promotionId: 'promo-2',
        billerId: 'biller-1',
        name: 'Disabled',
        startsAt: new Date('2026-12-18T00:00:00Z'),
        endsAt: new Date('2026-12-19T00:00:00Z'),
        feeOverrideEgp: '0.00',
        status: 'DISABLED',
        createdByStaffId: 'staff-1',
      },
      now,
    });
    expect(disabledResult.feeEgp).toBe('2.50');
    expect(disabledResult.promotionId).toBeNull();
  });

  it('S3-PAY-01 - computes 40% agent commission rounded half-up and zero for zero fee', () => {
    expect(commission.calculate('2.50')).toEqual({
      baseFeeEgp: '2.50',
      rateBps: 4000,
      amountEgp: '1.00',
    });
    expect(commission.calculate('1.01')).toEqual({
      baseFeeEgp: '1.01',
      rateBps: 4000,
      amountEgp: '0.40',
    });
    expect(commission.calculate('0.00')).toEqual({
      baseFeeEgp: '0.00',
      rateBps: 4000,
      amountEgp: '0.00',
    });
  });
});
