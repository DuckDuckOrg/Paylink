import { Money } from '@paylink/platform';
import { FeeCalculator } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-calculator.service';
import { FlatFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/flat-fee-strategy.service';
import { PercentWithFloorStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/percent-with-floor-strategy.service';
import { PromotionPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/promotion-policy.service';
import { RoundingPolicy } from '../../apps/s3-payment-orchestration/src/fees-commissions/rounding-policy.service';
import { TieredFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/tiered-fee-strategy.service';
import { ZeroFeeStrategy } from '../../apps/s3-payment-orchestration/src/fees-commissions/zero-fee-strategy.service';
import {
  MemoryFeeRuleRepository,
  MemoryPromotionRepository,
  promotion,
  uuid,
} from '../doubles/s3-fakes';

const BILLER = uuid(10);
const AT = new Date('2026-12-17T12:00:00Z');

function calculator(rows: MemoryFeeRuleRepository, promotions = new MemoryPromotionRepository()) {
  return {
    fees: new FeeCalculator(
      rows,
      new PromotionPolicy(promotions),
      new RoundingPolicy(),
      new FlatFeeStrategy(),
      new PercentWithFloorStrategy(),
      new TieredFeeStrategy(),
      new ZeroFeeStrategy(),
    ),
    promotions,
  };
}

describe('S3-PAY-01 - fee calculation', () => {
  it('S3-PAY-01 - ElectroCo and AquaCo pay a 2.50 flat fee', async () => {
    const rows = new MemoryFeeRuleRepository();
    await rows.create({
      billerId: BILLER,
      version: 1,
      formulaType: 'FLAT',
      flatAmountEgp: '2.50',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    });

    const result = await calculator(rows).fees.calculate(BILLER, Money.from('100.00'), AT);
    expect(result.fee.amount).toBe('2.50');
    expect(result.effectiveRule.version).toBe(1);
  });

  it('S3-PAY-01 - TopUpNet pays max(1.5% of the bill, 1.00)', async () => {
    const rows = new MemoryFeeRuleRepository();
    await rows.create({
      billerId: BILLER,
      version: 1,
      formulaType: 'PERCENT_WITH_FLOOR',
      rateBps: 150,
      minFeeEgp: '1.00',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    });

    const fees = calculator(rows).fees;
    expect((await fees.calculate(BILLER, Money.from('100.00'), AT)).fee.amount).toBe('1.50');
    expect((await fees.calculate(BILLER, Money.from('60.00'), AT)).fee.amount).toBe('1.00');
  });

  it('S3-PAY-01 - NetCo selects its tier from the unrounded bill amount', async () => {
    const rows = new MemoryFeeRuleRepository();
    await rows.create({
      billerId: BILLER,
      version: 1,
      formulaType: 'TIERED',
      flatAmountEgp: '2.00',
      rateBps: 200,
      tierThresholdEgp: '200.00',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    });

    const fees = calculator(rows).fees;
    expect((await fees.calculate(BILLER, Money.from('200.00'), AT)).fee.amount).toBe('2.00');
    expect((await fees.calculate(BILLER, Money.from('200.01'), AT)).fee.amount).toBe('4.00');
  });

  it('S3-PAY-01 - a max fee caps the calculated fee', async () => {
    const rows = new MemoryFeeRuleRepository();
    await rows.create({
      billerId: BILLER,
      version: 1,
      formulaType: 'PERCENT_WITH_FLOOR',
      rateBps: 1000,
      minFeeEgp: '1.00',
      maxFeeEgp: '3.00',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    });

    const result = await calculator(rows).fees.calculate(BILLER, Money.from('100.00'), AT);
    expect(result.fee.amount).toBe('3.00');
  });

  it('S3-PAY-01 - an active promotion makes the fee zero for the whole window', async () => {
    const rows = new MemoryFeeRuleRepository();
    const promotions = new MemoryPromotionRepository();
    await rows.create({
      billerId: BILLER,
      version: 1,
      formulaType: 'FLAT',
      flatAmountEgp: '2.50',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    });
    await promotions.create(promotion({ billerId: BILLER }));

    const result = await calculator(rows, promotions).fees.calculate(
      BILLER,
      Money.from('100.00'),
      AT,
    );
    expect(result.fee.amount).toBe('0.00');
    expect(result.promotionId).toBe(uuid(200));
  });

  it('S3-PAY-01 - a promotion override never raises the documented zero fee', async () => {
    const rows = new MemoryFeeRuleRepository();
    const promotions = new MemoryPromotionRepository();
    await rows.create({
      billerId: BILLER,
      version: 1,
      formulaType: 'FLAT',
      flatAmountEgp: '2.50',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    });
    await promotions.create(promotion({ billerId: BILLER, feeOverrideEgp: '1.00' }));

    const result = await calculator(rows, promotions).fees.calculate(
      BILLER,
      Money.from('100.00'),
      AT,
    );

    expect(result.fee.amount).toBe('0.00');
  });

  it('S3-PAY-01 - rounds half-up exactly once at quote time', async () => {
    const rows = new MemoryFeeRuleRepository();
    await rows.create({
      billerId: BILLER,
      version: 1,
      formulaType: 'PERCENT_WITH_FLOOR',
      rateBps: 5000,
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    });

    // 0.01 * 50% = 0.005 EGP -> one half-up rounding -> 0.01.
    const result = await calculator(rows).fees.calculate(BILLER, Money.from('0.01'), AT);
    expect(result.fee.amount).toBe('0.01');
  });

  it('S3-PAY-01 - a zero formula yields no fee', async () => {
    const rows = new MemoryFeeRuleRepository();
    await rows.create({
      billerId: BILLER,
      version: 1,
      formulaType: 'ZERO',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    });

    const result = await calculator(rows).fees.calculate(BILLER, Money.from('100.00'), AT);
    expect(result.fee.amount).toBe('0.00');
  });

  it('S3-PAY-01 - no effective rule is an explicit 422, never a free quote', async () => {
    const rows = new MemoryFeeRuleRepository();
    await expect(
      calculator(rows).fees.calculate(BILLER, Money.from('100.00'), AT),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'FEE_RULE_MISSING' }),
    });
  });
});
