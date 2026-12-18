import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';

const BPS_DIVISOR = 10_000n;

/**
 * Exact decimal rounding (half-up, two decimal places) using integer minor
 * units (piastres) so floating-point precision loss is impossible.
 */
@Injectable()
export class RoundingPolicy {
  roundHalfUp(value: string): Money {
    return Money.roundHalfUp(value);
  }

  /** Computes `amountEgp * bps / 10000` rounded half-up to 2 decimals. */
  multiplyBps(amountEgp: string, bps: number): string {
    const minor = BigInt(Money.from(amountEgp).amount.replace('.', ''));
    const product = minor * BigInt(bps);
    const quotient = product / BPS_DIVISOR;
    const remainder = product % BPS_DIVISOR;
    const rounded = remainder * 2n >= BPS_DIVISOR ? quotient + 1n : quotient;
    const whole = rounded / 100n;
    const cents = (rounded % 100n).toString().padStart(2, '0');
    return `${whole}.${cents}`;
  }
}
