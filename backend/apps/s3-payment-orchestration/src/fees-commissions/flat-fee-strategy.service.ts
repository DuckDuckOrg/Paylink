import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';

export interface FeeRuleInputs {
  flatAmountEgp?: { toString(): string } | string | null;
  rateBps?: number | null;
  minFeeEgp?: { toString(): string } | string | null;
  maxFeeEgp?: { toString(): string } | string | null;
  tierThresholdEgp?: { toString(): string } | string | null;
}

@Injectable()
export class FlatFeeStrategy {
  calculate(_amountEgp: string, rule: FeeRuleInputs): string {
    return Money.from(rule.flatAmountEgp?.toString() ?? '0.00').amount;
  }
}
