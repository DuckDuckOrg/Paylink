import { PaymentAnalyticsRow } from '../../apps/s7-reconciliation/src/admin-analytics/domain/payment-analytics-row';
import {
  PAYMENT_ANALYTICS_AGGREGATE_TYPE as S7_AGGREGATE_TYPE,
  PAYMENT_ANALYTICS_EVENT_TYPE as S7_EVENT_TYPE,
} from '../../apps/s7-reconciliation/src/admin-analytics/domain/payment-analytics-projection';
import {
  PAYMENT_ANALYTICS_AGGREGATE_TYPE,
  PAYMENT_ANALYTICS_EVENT_TYPE,
  analyticsSnapshot,
} from '../../apps/s3-payment-orchestration/src/payments/domain/payment-analytics-snapshot';
import { paymentRow } from '../doubles/s3-fakes';

/**
 * Test-only cross-service import: S3's runtime never imports S7's source, but
 * this proves the producer payload still matches the consumer's parser.
 * S7's own suite covers DISTINCT ON dedupe and redelivery
 * (`s7-analytics-projection.spec.ts`, `s7-daily-totals.spec.ts`).
 */
describe('#74 - S3 producer and S7 consumer contract', () => {
  it('#74 - S3 aggregate and event constants equal S7 values', () => {
    expect(PAYMENT_ANALYTICS_AGGREGATE_TYPE).toBe(S7_AGGREGATE_TYPE);
    expect(PAYMENT_ANALYTICS_EVENT_TYPE).toBe(S7_EVENT_TYPE);
  });

  it('#74 - S7 PaymentAnalyticsRow.parse accepts every S3 snapshot', () => {
    for (const state of ['COMPLETED', 'FAILED', 'REJECTED'] as const) {
      const snapshot = analyticsSnapshot(
        paymentRow({ state, amountEgp: '250.00', feeEgp: '2.50' }),
        '1.00',
      );

      const parsed = PaymentAnalyticsRow.parse(snapshot);

      expect(parsed.state).toBe(state);
      expect(parsed.paymentCount).toBe(1);
      expect(parsed.paymentAmountEgp.amount).toBe('250.00');
      expect(parsed.feeEgp.amount).toBe('2.50');
      expect(parsed.commissionEgp.amount).toBe('1.00');
    }
  });
});
