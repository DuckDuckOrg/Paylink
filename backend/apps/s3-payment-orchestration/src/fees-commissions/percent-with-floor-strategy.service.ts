import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { FeeRuleInputs } from './flat-fee-strategy.service';
import { RoundingPolicy } from './rounding-policy.service';

const toMinor = (amount: string): bigint => BigInt(Money.from(amount).amount.replace('.', ''));

@Injectable()
export class PercentWithFloorStrategy {
  constructor(private readonly rounding: RoundingPolicy) {}

  calculate(amountEgp: string, rule: FeeRuleInputs): string {
    const computed = this.rounding.multiplyBps(amountEgp, rule.rateBps ?? 0);
    const floor = Money.from(rule.minFeeEgp?.toString() ?? '0.00').amount;
    let fee = toMinor(computed) >= toMinor(floor) ? computed : floor;
    if (rule.maxFeeEgp !== undefined && rule.maxFeeEgp !== null) {
      const cap = Money.from(rule.maxFeeEgp.toString()).amount;
      if (toMinor(fee) > toMinor(cap)) {
        fee = cap;
      }
    }
    return fee;
  }
}
