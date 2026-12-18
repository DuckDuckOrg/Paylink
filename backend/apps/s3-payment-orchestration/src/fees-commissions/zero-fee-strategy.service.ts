import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { FeeRule } from '@prisma/client';
import { FeeFormulaStrategy } from './fee-formula-strategy';

/** An explicit zero fee, e.g. an internal or promotional biller rule. */
@Injectable()
export class ZeroFeeStrategy implements FeeFormulaStrategy {
  supports(type: FeeRule['formulaType']): boolean {
    return type === 'ZERO';
  }

  calculate(_rule: FeeRule, _amount: Money): Money {
    return Money.zero;
  }
}
