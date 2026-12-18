import { Money } from '@paylink/platform';
import type { FeeRule } from '@prisma/client';

/** One pricing formula; the calculator picks the strategy the rule names. */
export interface FeeFormulaStrategy {
  supports(type: FeeRule['formulaType']): boolean;
  calculate(rule: FeeRule, amount: Money): Money;
}
