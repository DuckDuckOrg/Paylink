import { Money, PAYMENT_STATES } from '@paylink/platform';

type PaymentState = (typeof PAYMENT_STATES)[number];

const isObject = (value: unknown): value is { [key: string]: unknown } =>
  typeof value === 'object' && value !== null;

const isPaymentState = (value: unknown): value is PaymentState =>
  typeof value === 'string' && (PAYMENT_STATES as readonly string[]).includes(value);

const money = (value: unknown, field: string): Money => {
  if (typeof value !== 'string') {
    throw new TypeError(`Payment projection ${field} must be a decimal string`);
  }
  try {
    return Money.from(value);
  } catch {
    throw new TypeError(`Payment projection ${field} must be a two-place EGP decimal`);
  }
};

/**
 * One aggregated payment bucket for a biller and business day, parsed from the
 * S7 `recon_projection` payload. Money is validated as a two-place EGP string;
 * a malformed value is rejected, never coerced.
 */
export class PaymentAnalyticsRow {
  constructor(
    readonly billerId: string,
    readonly state: PaymentState,
    readonly paymentCount: number,
    readonly paymentAmountEgp: Money,
    readonly feeEgp: Money,
    readonly commissionEgp: Money,
  ) {}

  static parse(payload: unknown): PaymentAnalyticsRow {
    if (!isObject(payload)) {
      throw new TypeError('Payment projection payload must be an object');
    }
    const billerId = payload['billerId'];
    const state = payload['state'];
    const paymentCount = payload['paymentCount'];
    const paymentAmountEgp = payload['paymentAmountEgp'];
    const feeEgp = payload['feeEgp'];
    const commissionEgp = payload['commissionEgp'];

    if (typeof billerId !== 'string' || billerId.length === 0) {
      throw new TypeError('Payment projection billerId must be a non-empty string');
    }
    if (!isPaymentState(state)) {
      throw new TypeError(`Unknown payment state in projection: ${String(state)}`);
    }
    if (typeof paymentCount !== 'number' || !Number.isInteger(paymentCount) || paymentCount < 0) {
      throw new TypeError('Payment projection paymentCount must be a non-negative integer');
    }
    return new PaymentAnalyticsRow(
      billerId,
      state,
      paymentCount,
      money(paymentAmountEgp, 'paymentAmountEgp'),
      money(feeEgp, 'feeEgp'),
      money(commissionEgp, 'commissionEgp'),
    );
  }

  plus(other: PaymentAnalyticsRow): PaymentAnalyticsRow {
    return new PaymentAnalyticsRow(
      this.billerId,
      this.state,
      this.paymentCount + other.paymentCount,
      this.paymentAmountEgp.add(other.paymentAmountEgp),
      this.feeEgp.add(other.feeEgp),
      this.commissionEgp.add(other.commissionEgp),
    );
  }
}
