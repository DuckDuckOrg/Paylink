import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { Money } from '@paylink/platform';

/** One half-up rounding, applied once when the quote is created. */
@Injectable()
export class RoundingPolicy {
  roundHalfUp(amount: Money): Money {
    return Money.roundHalfUp(amount.amount);
  }

  /** Rounds an arbitrary decimal string once, half-up, to EGP. */
  roundDecimal(value: string): Money {
    return Money.roundHalfUp(value);
  }
}

export function requireFeeRuleAmount(value: unknown, field: string): Money {
  if (value === null || value === undefined) {
    throw new UnprocessableEntityException({
      code: 'FEE_RULE_INVALID',
      message: `Fee rule is missing ${field}`,
    });
  }
  return Money.from((value as { toFixed(scale: number): string }).toFixed(2));
}
