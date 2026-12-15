import { PaymentAnalyticsRow } from '../../apps/s7-reconciliation/src/admin-analytics/domain/payment-analytics-row';

const payload = {
  billerId: 'b-1',
  state: 'COMPLETED',
  paymentCount: 2,
  paymentAmountEgp: '100.00',
  feeEgp: '2.50',
  commissionEgp: '1.00',
};

describe('PaymentAnalyticsRow - validated projection JSON', () => {
  it('parses a well-formed projection into Money values', () => {
    const row = PaymentAnalyticsRow.parse(payload);

    expect(row).toMatchObject({ billerId: 'b-1', state: 'COMPLETED', paymentCount: 2 });
    expect(row.paymentAmountEgp.amount).toBe('100.00');
    expect(row.feeEgp.amount).toBe('2.50');
    expect(row.commissionEgp.amount).toBe('1.00');
  });

  it('rejects a malformed money string instead of coercing it', () => {
    expect(() => PaymentAnalyticsRow.parse({ ...payload, feeEgp: '2.5' })).toThrow(TypeError);
    expect(() => PaymentAnalyticsRow.parse({ ...payload, paymentAmountEgp: 100 })).toThrow(
      TypeError,
    );
  });

  it('rejects an unknown state', () => {
    expect(() => PaymentAnalyticsRow.parse({ ...payload, state: 'SETTLED' })).toThrow(TypeError);
  });

  it('rejects a negative or fractional payment count', () => {
    expect(() => PaymentAnalyticsRow.parse({ ...payload, paymentCount: -1 })).toThrow(TypeError);
    expect(() => PaymentAnalyticsRow.parse({ ...payload, paymentCount: 1.5 })).toThrow(TypeError);
  });

  it('combines buckets with exact money arithmetic', () => {
    const combined = PaymentAnalyticsRow.parse(payload).plus(
      PaymentAnalyticsRow.parse({ ...payload, paymentCount: 3, paymentAmountEgp: '0.10' }),
    );

    expect(combined.paymentCount).toBe(5);
    expect(combined.paymentAmountEgp.amount).toBe('100.10');
  });
});
