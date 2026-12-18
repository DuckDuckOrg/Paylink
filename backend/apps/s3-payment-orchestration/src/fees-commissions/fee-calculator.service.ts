import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { FeeRule } from '@prisma/client';
import type { FeeCalculation } from './domain/fee-calculation';
import { FeeFormulaStrategy } from './fee-formula-strategy';
import { FeeMath } from './fee-math';
import { FlatFeeStrategy } from './flat-fee-strategy.service';
import { PercentWithFloorStrategy } from './percent-with-floor-strategy.service';
import { PromotionPolicy } from './promotion-policy.service';
import { FeeRuleRepository } from './repositories/fee-rule.repository';
import { RoundingPolicy, requireFeeRuleAmount } from './rounding-policy.service';
import { TieredFeeStrategy } from './tiered-fee-strategy.service';
import { ZeroFeeStrategy } from './zero-fee-strategy.service';

/**
 * Applies the effective fee rule to the bill amount: the formula rounds
 * half-up once, the floor raises it, the cap lowers it, and an active
 * promotion replaces it. The rule version and promotion are returned so the
 * quote can lock them.
 */
@Injectable()
export class FeeCalculator {
  private readonly strategies: FeeFormulaStrategy[];

  constructor(
    private readonly rules: FeeRuleRepository,
    private readonly promotions: PromotionPolicy,
    private readonly rounding: RoundingPolicy,
    flat: FlatFeeStrategy,
    percent: PercentWithFloorStrategy,
    tiered: TieredFeeStrategy,
    zero: ZeroFeeStrategy,
  ) {
    this.strategies = [flat, percent, tiered, zero];
  }

  async calculate(billerId: string, amount: Money, date: Date): Promise<FeeCalculation> {
    const effectiveRule = await this.rules.findEffective(billerId, date);
    if (!effectiveRule) {
      throw new UnprocessableEntityException({
        code: 'FEE_RULE_MISSING',
        message: 'No effective fee rule exists for this biller.',
      });
    }

    const promotion = await this.promotions.activePromotion(billerId, date);
    // §2.6: an active promotion is 0.00 for the whole window. The stored
    // override is admin configuration that S3-3 owns; it never raises the
    // customer price above the documented zero.
    const fee = promotion ? Money.zero : this.applyStrategy(effectiveRule, amount);

    const rounded = this.rounding.roundHalfUp(fee);
    const capped =
      effectiveRule.maxFeeEgp === null || effectiveRule.maxFeeEgp === undefined
        ? rounded
        : FeeMath.min(rounded, requireFeeRuleAmount(effectiveRule.maxFeeEgp, 'maxFeeEgp'));

    return {
      fee: capped,
      effectiveRule,
      promotionId: promotion?.promotionId ?? null,
    };
  }

  private applyStrategy(rule: FeeRule, amount: Money): Money {
    const strategy = this.strategies.find((candidate) => candidate.supports(rule.formulaType));
    if (!strategy) {
      throw new UnprocessableEntityException({
        code: 'FEE_RULE_INVALID',
        message: `Unsupported fee formula ${rule.formulaType}`,
      });
    }
    return strategy.calculate(rule, amount);
  }
}
