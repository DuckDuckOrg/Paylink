import { MONEY_EGP } from './api-enums';

const MINOR_PER_EGP = 100n;
const MINOR_PATTERN = /^(-?)(\d{1,13})(?:\.(\d+))?$/;

/**
 * Exact EGP money. Amounts are held as integer piastres (BigInt), never a
 * float and never a Prisma Decimal, so arithmetic is exact and reversible.
 *
 * The wire form is always a decimal string with two places (`"12.30"`),
 * matching `MONEY_EGP`; a JSON number is never accepted.
 */
export class Money {
  private constructor(private readonly minor: bigint) {}

  static readonly zero = new Money(0n);

  /** Parse an exact two-place amount such as `"12.30"`. */
  static from(amount: string): Money {
    if (!MONEY_EGP.test(amount)) {
      throw new RangeError(`Money must be a two-place EGP decimal string, got "${amount}"`);
    }
    return new Money(BigInt(amount.replace('.', '')));
  }

  /** Round an arbitrary decimal string to two places, halves away from zero. */
  static roundHalfUp(value: string): Money {
    const match = MINOR_PATTERN.exec(value.trim());
    if (!match) {
      throw new RangeError(`Not a decimal amount: "${value}"`);
    }
    const [, sign, whole, fraction = ''] = match;
    const padded = fraction.padEnd(3, '0');
    let minor = BigInt(whole) * MINOR_PER_EGP + BigInt(padded.slice(0, 2));
    if (Number(padded[2]) >= 5) {
      minor += 1n;
    }
    return new Money(sign === '-' ? -minor : minor);
  }

  /** Two-place EGP decimal string, e.g. `"12.30"`. */
  get amount(): string {
    const negative = this.minor < 0n;
    const abs = negative ? -this.minor : this.minor;
    const whole = abs / MINOR_PER_EGP;
    const cents = (abs % MINOR_PER_EGP).toString().padStart(2, '0');
    return `${negative ? '-' : ''}${whole}.${cents}`;
  }

  get currency(): 'EGP' {
    return 'EGP';
  }

  add(other: Money): Money {
    return new Money(this.minor + other.minor);
  }

  subtract(other: Money): Money {
    return new Money(this.minor - other.minor);
  }

  isPositive(): boolean {
    return this.minor > 0n;
  }

  equals(other: Money): boolean {
    return this.minor === other.minor;
  }
}
