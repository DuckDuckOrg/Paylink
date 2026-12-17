/**
 * Minimal exact decimal for unit fakes. Unit tests resolve `@prisma/client`
 * from the tooling package, which is not generated, so `Prisma.Decimal` is not
 * available there. The real client is used in integration tests.
 */
export class TestDecimal {
  private readonly minor: bigint;

  constructor(value: string | number | bigint | TestDecimal) {
    if (value instanceof TestDecimal) {
      this.minor = value.minor;
      return;
    }
    if (typeof value === 'bigint') {
      // Internal arithmetic passes minor units.
      this.minor = value;
      return;
    }
    if (typeof value === 'number') {
      this.minor = BigInt(Math.round(value * 100));
      return;
    }
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
    if (!match) throw new Error(`Not a decimal: ${value}`);
    const sign = match[1] === '-' ? -1n : 1n;
    const fraction = (match[3] ?? '').padEnd(2, '0').slice(0, 2);
    this.minor = sign * (BigInt(match[2]) * 100n + BigInt(fraction || '0'));
  }

  private other(value: unknown): TestDecimal {
    if (value instanceof TestDecimal) return value;
    if (typeof value === 'object' && value !== null) {
      return new TestDecimal(String(value));
    }
    return new TestDecimal(value as string | number | bigint);
  }

  add(value: unknown): TestDecimal {
    return new TestDecimal(this.minor + this.other(value).minor);
  }

  sub(value: unknown): TestDecimal {
    return new TestDecimal(this.minor - this.other(value).minor);
  }

  lessThan(value: unknown): boolean {
    return this.minor < this.other(value).minor;
  }

  gt(value: unknown): boolean {
    return this.minor > this.other(value).minor;
  }

  equals(value: unknown): boolean {
    return this.minor === this.other(value).minor;
  }

  isPositive(): boolean {
    return this.minor > 0n;
  }

  toFixed(_places = 2): string {
    const negative = this.minor < 0n;
    const absolute = negative ? -this.minor : this.minor;
    return `${negative ? '-' : ''}${absolute / 100n}.${(absolute % 100n)
      .toString()
      .padStart(2, '0')}`;
  }

  toString(): string {
    return this.toFixed(2);
  }
}

export const dec = (value: string | number | bigint | TestDecimal): TestDecimal =>
  new TestDecimal(value);
