import { Money } from '../../platform/src/contracts/money';

describe('Money - exact EGP value object', () => {
  it('keeps two-place amounts exact instead of using floats', () => {
    expect(Money.from('0.10').add(Money.from('0.20')).amount).toBe('0.30');
    expect(Money.from('1.00').subtract(Money.from('0.30')).amount).toBe('0.70');
  });

  it('rejects amounts that are not two-place EGP strings', () => {
    expect(() => Money.from('12.3')).toThrow(RangeError);
    expect(() => Money.from('12')).toThrow(RangeError);
    expect(() => Money.from('EGP 12.30')).toThrow(RangeError);
  });

  it('rounds half up to two places', () => {
    expect(Money.roundHalfUp('1.005').amount).toBe('1.01');
    expect(Money.roundHalfUp('1.004').amount).toBe('1.00');
    expect(Money.roundHalfUp('2.5').amount).toBe('2.50');
    expect(Money.roundHalfUp('-1.005').amount).toBe('-1.01');
  });

  it('reports positivity at the boundary', () => {
    expect(Money.from('0.00').isPositive()).toBe(false);
    expect(Money.from('0.01').isPositive()).toBe(true);
  });

  it('always reports EGP as the currency', () => {
    expect(Money.from('1.00').currency).toBe('EGP');
  });
});
