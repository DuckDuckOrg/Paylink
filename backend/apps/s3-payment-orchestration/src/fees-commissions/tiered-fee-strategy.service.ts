import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { FeeRuleInputs } from './flat-fee-strategy.service';

const toMinor = (amount: string): bigint => BigInt(Money.from(amount).amount.replace('.', ''));

@Injectable()
export class TieredFeeStrategy {
  calculate(amountEgp: string, rule: FeeRuleInputs): string {
    const threshold = Money.from(rule.tierThresholdEgp?.toString() ?? '0.00').amount;
    const lowerFee = Money.from(rule.flatAmountEgp?.toString() ?? '0.00').amount;
    const upperFee = Money.from(rule.maxFeeEgp?.toString() ?? lowerFee).amount;
    return toMinor(amountEgp) <= toMinor(threshold) ? lowerFee : upperFee;
  }
}
