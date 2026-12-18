import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { FeeRule } from '@prisma/client';
import { FeeMath } from './fee-math';
import { FeeFormulaStrategy } from './fee-formula-strategy';
import { requireFeeRuleAmount } from './rounding-policy.service';

/**
 * Below or at `tierThresholdEgp` the flat amount applies; above it the
 * percentage does. The tier is selected from the unrounded bill amount, so
 * 200.00 and 200.01 can fall in different tiers.
 */
@Injectable()
export class TieredFeeStrategy implements FeeFormulaStrategy {
  supports(type: FeeRule['formulaType']): boolean {
    return type === 'TIERED';
  }

  calculate(rule: FeeRule, amount: Money): Money {
    const threshold = requireFeeRuleAmount(rule.tierThresholdEgp, 'tierThresholdEgp');
    if (FeeMath.minor(amount) <= FeeMath.minor(threshold)) {
      return requireFeeRuleAmount(rule.flatAmountEgp, 'flatAmountEgp');
    }
    if (rule.rateBps === null || rule.rateBps === undefined) {
      requireFeeRuleAmount(null, 'rateBps');
    }
    const percent = FeeMath.multiplyBps(amount, rule.rateBps as number);
    const floor =
      rule.minFeeEgp === null || rule.minFeeEgp === undefined
        ? Money.zero
        : requireFeeRuleAmount(rule.minFeeEgp, 'minFeeEgp');
    return FeeMath.max(percent, floor);
  }
}
