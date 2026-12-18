import { jest } from '@jest/globals';
import { Money } from '@paylink/platform';
import { AmountTierLimitFilter } from '../../apps/s4-fraud-risk/src/fraud-checks/amount-tier-limit-filter.service';

const CUSTOMER_ID = '00000000-0000-4000-8000-000000000001';
const toMinor = (v: string) => BigInt(Money.from(v).amount.replace('.', ''));

describe('S4 AmountTierLimitFilter', () => {
  const makeFilter = (tier: 'BASIC' | 'VERIFIED' = 'BASIC') => {
    let consumedMinor = 0n;
    const rule = {
      limitRuleId: `rule-${tier}`,
      verificationTier: tier,
      version: 1,
      minPaymentEgp: '5.00',
      maxPaymentEgp: '10000.00',
      singlePaymentCapEgp: tier === 'BASIC' ? '5000.00' : '10000.00',
      dailyAllowanceEgp: tier === 'BASIC' ? '5000.00' : '30000.00',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      effectiveTo: null,
      createdByStaffId: '00000000-0000-4000-8000-000000000000',
    };
    const limits = {
      findEffective: jest.fn(async () => rule),
      findMaxVersion: jest.fn(async () => 1),
      create: jest.fn(async () => rule),
    };
    const allowances = {
      reserve: jest.fn(async (input: { limitEgp: string; amountEgp: string }) => {
        const next = consumedMinor + toMinor(input.amountEgp);
        if (next > toMinor(input.limitEgp)) {
          return false;
        }
        consumedMinor = next;
        return true;
      }),
      release: jest.fn(async (_c: string, _d: Date, amountEgp: string) => {
        const diff = consumedMinor - toMinor(amountEgp);
        consumedMinor = diff > 0n ? diff : 0n;
      }),
    };
    return { filter: new AmountTierLimitFilter(limits as never, allowances as never), allowances };
  };

  it('rejects 4.99 EGP and 10000.01 EGP bill amounts; accepts 5.00 EGP and 10000.00 EGP', async () => {
    const basic = makeFilter('BASIC');
    const below = await basic.filter.reserveAndCheck({
      customerId: CUSTOMER_ID,
      verificationTier: 'BASIC',
      amountEgp: '4.99',
      totalEgp: '7.49',
      paymentRef: 'PL-1',
    });
    expect(below.allowed).toBe(false);
    expect(below.code).toBe('PAYMENT_LIMIT_EXCEEDED');

    const atMin = await basic.filter.reserveAndCheck({
      customerId: CUSTOMER_ID,
      verificationTier: 'BASIC',
      amountEgp: '5.00',
      totalEgp: '7.50',
      paymentRef: 'PL-2',
    });
    expect(atMin.allowed).toBe(true);

    const verified = makeFilter('VERIFIED');
    const aboveMax = await verified.filter.reserveAndCheck({
      customerId: CUSTOMER_ID,
      verificationTier: 'VERIFIED',
      amountEgp: '10000.01',
      totalEgp: '10002.51',
      paymentRef: 'PL-3',
    });
    expect(aboveMax.allowed).toBe(false);

    const atMax = await verified.filter.reserveAndCheck({
      customerId: CUSTOMER_ID,
      verificationTier: 'VERIFIED',
      amountEgp: '10000.00',
      totalEgp: '10000.00',
      paymentRef: 'PL-4',
    });
    expect(atMax.allowed).toBe(true);
  });

  it('enforces Basic 5000.00 daily allowance on total and restores on release', async () => {
    const { filter } = makeFilter('BASIC');

    const first = await filter.reserveAndCheck({
      customerId: CUSTOMER_ID,
      verificationTier: 'BASIC',
      amountEgp: '4997.50',
      totalEgp: '5000.00',
      paymentRef: 'PL-5',
    });
    expect(first.allowed).toBe(true);

    const over = await filter.reserveAndCheck({
      customerId: CUSTOMER_ID,
      verificationTier: 'BASIC',
      amountEgp: '5.00',
      totalEgp: '7.50',
      paymentRef: 'PL-6',
    });
    expect(over.allowed).toBe(false);
    expect(over.code).toBe('PAYMENT_LIMIT_EXCEEDED');

    await filter.release({
      customerId: CUSTOMER_ID,
      businessDate: first.businessDate,
      totalEgp: '5000.00',
    });

    const afterRelease = await filter.reserveAndCheck({
      customerId: CUSTOMER_ID,
      verificationTier: 'BASIC',
      amountEgp: '10.00',
      totalEgp: '12.50',
      paymentRef: 'PL-7',
    });
    expect(afterRelease.allowed).toBe(true);
  });

  it('S4-LIMIT-01 - handles Decimal-like rule values whose toString omits trailing zeros', async () => {
    const decimal = (raw: string, fixed: string) => ({
      toString: () => raw,
      toFixed: () => fixed,
    });
    const limits = {
      findEffective: jest.fn(async () => ({
        limitRuleId: 'rule-decimal',
        verificationTier: 'BASIC',
        version: 1,
        minPaymentEgp: decimal('5', '5.00'),
        maxPaymentEgp: decimal('10000', '10000.00'),
        singlePaymentCapEgp: decimal('5000', '5000.00'),
        dailyAllowanceEgp: decimal('5000', '5000.00'),
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        effectiveTo: null,
        createdByStaffId: '00000000-0000-4000-8000-000000000000',
      })),
      findMaxVersion: jest.fn(async () => 1),
      create: jest.fn(),
    };
    const allowances = {
      reserve: jest.fn(async () => true),
      release: jest.fn(async () => undefined),
    };
    const filter = new AmountTierLimitFilter(limits as never, allowances as never);
    const decision = await filter.reserveAndCheck({
      customerId: CUSTOMER_ID,
      verificationTier: 'BASIC',
      amountEgp: '25.00',
      totalEgp: '25.00',
      paymentRef: 'PL-DEC-1',
    });
    expect(decision.allowed).toBe(true);
    expect(allowances.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ limitEgp: '5000.00', amountEgp: '25.00' }),
    );
  });
});
