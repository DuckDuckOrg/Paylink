import { Money } from '@paylink/platform';
import type { Payment } from '@prisma/client';
import type { PaymentEvent } from './payment-event';

/**
 * The cross-service analytics contract S7 parses. S3 defines the strings
 * locally; a test-only import of S7's constants proves they still agree, so
 * runtime S3 never depends on another service's source.
 */
export const PAYMENT_ANALYTICS_AGGREGATE_TYPE = 'PaymentAnalytics';
export const PAYMENT_ANALYTICS_EVENT_TYPE = 'payment.analytics.recorded';

export type PaymentAnalyticsState = 'COMPLETED' | 'FAILED' | 'REJECTED';

/**
 * The transitions that contribute a snapshot: entries into Completed, Failed
 * or Rejected. Refund moves are deliberately absent - a refund decision would
 * otherwise move a payment's metrics to another business day.
 */
export const PAYMENT_ANALYTICS_EVENTS: readonly PaymentEvent[] = [
  'SUCCESS_CONFIRMED',
  'CHECKS_FAILED',
  'EXPLICIT_REFUSAL',
  'DISPATCH_ABORTED',
  'RESULT_SUCCESS',
  'RESULT_FAILURE',
];

export function contributesAnalytics(event: PaymentEvent): boolean {
  return PAYMENT_ANALYTICS_EVENTS.includes(event);
}

/** One complete snapshot for one payment; S7 keeps the newest per aggregate id. */
export interface PaymentAnalyticsSnapshot {
  billerId: string;
  state: PaymentAnalyticsState;
  paymentCount: number;
  paymentAmountEgp: string;
  feeEgp: string;
  commissionEgp: string;
}

/**
 * Pure payload builder. A state outside Completed/Failed/Rejected is not an
 * analytics bucket, so the caller gets `null` instead of a partial row.
 */
export function analyticsSnapshot(
  payment: Pick<Payment, 'billerId' | 'state' | 'amountEgp' | 'feeEgp'>,
  commissionEgp = '0.00',
): PaymentAnalyticsSnapshot | null {
  if (payment.state !== 'COMPLETED' && payment.state !== 'FAILED' && payment.state !== 'REJECTED') {
    return null;
  }
  return {
    billerId: payment.billerId,
    state: payment.state,
    paymentCount: 1,
    paymentAmountEgp: payment.amountEgp.toFixed(2),
    feeEgp: payment.feeEgp.toFixed(2),
    commissionEgp: Money.roundHalfUp(commissionEgp).amount,
  };
}
