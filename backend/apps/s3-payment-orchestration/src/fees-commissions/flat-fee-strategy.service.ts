import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { FeeRule } from '@prisma/client';
import { FeeFormulaStrategy } from './fee-formula-strategy';
import { requireFeeRuleAmount } from './rounding-policy.service';

/** `flatAmountEgp` regardless of the bill. */
@Injectable()
export class FlatFeeStrategy implements FeeFormulaStrategy {
  supports(type: FeeRule['formulaType']): boolean {
    return type === 'FLAT';
  }

  calculate(rule: FeeRule, _amount: Money): Money {
    return requireFeeRuleAmount(rule.flatAmountEgp, 'flatAmountEgp');
  }
}
