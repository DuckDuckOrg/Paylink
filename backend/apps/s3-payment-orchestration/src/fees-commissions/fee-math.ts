import { Money } from '@paylink/platform';

const MINOR_PER_EGP = 100n;
const BASIS_POINTS = 10_000n;
const HALF = BASIS_POINTS / 2n;

/**
 * Exact fee arithmetic on `Money`. Amounts are integer piastres, so a basis
 * point rate is integer math with one half-up division at the end; a float
 * never touches a price.
 */
export class FeeMath {
  static minor(amount: Money): bigint {
    return BigInt(amount.amount.replace('.', ''));
  }

  static fromMinor(minor: bigint): Money {
    const negative = minor < 0n;
    const absolute = negative ? -minor : minor;
    const whole = absolute / MINOR_PER_EGP;
    const fraction = (absolute % MINOR_PER_EGP).toString().padStart(2, '0');
    return Money.from(`${negative ? '-' : ''}${whole}.${fraction}`);
  }

  /** `amount * bps / 10000`, rounded half-up once to two places. */
  static multiplyBps(amount: Money, bps: number): Money {
    if (!Number.isInteger(bps) || bps < 0) {
      throw new RangeError(`bps must be a non-negative integer, got ${bps}`);
    }
    const numerator = FeeMath.minor(amount) * BigInt(bps);
    return FeeMath.fromMinor((numerator + HALF) / BASIS_POINTS);
  }

  /** `amount * numerator / denominator`, rounded half-up once. */
  static multiplyRatio(amount: Money, numerator: number, denominator: number): Money {
    if (!Number.isInteger(numerator) || numerator < 0) {
      throw new RangeError(`numerator must be a non-negative integer, got ${numerator}`);
    }
    if (!Number.isInteger(denominator) || denominator <= 0) {
      throw new RangeError(`denominator must be a positive integer, got ${denominator}`);
    }
    const divisor = BigInt(denominator);
    const product = FeeMath.minor(amount) * BigInt(numerator);
    return FeeMath.fromMinor((product + divisor / 2n) / divisor);
  }

  static max(left: Money, right: Money): Money {
    return FeeMath.minor(left) >= FeeMath.minor(right) ? left : right;
  }

  static min(left: Money, right: Money): Money {
    return FeeMath.minor(left) <= FeeMath.minor(right) ? left : right;
  }

  static isZero(amount: Money): boolean {
    return amount.amount === '0.00';
  }
}
