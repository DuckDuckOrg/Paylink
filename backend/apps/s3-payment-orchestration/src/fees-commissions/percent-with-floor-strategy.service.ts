import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { FeeRule } from '@prisma/client';
import { FeeMath } from './fee-math';
import { FeeFormulaStrategy } from './fee-formula-strategy';
import { requireFeeRuleAmount } from './rounding-policy.service';

/** `max(amount * rateBps / 10000, minFeeEgp)`, rounded half-up once. */
@Injectable()
export class PercentWithFloorStrategy implements FeeFormulaStrategy {
  supports(type: FeeRule['formulaType']): boolean {
    return type === 'PERCENT_WITH_FLOOR';
  }

  calculate(rule: FeeRule, amount: Money): Money {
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
