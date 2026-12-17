/**
 * Discriminator for daily analytics aggregates in `recon_projection`.
 *
 * Ordinary payment events use their own aggregate type (for example
 * `Payment`) and are never parsed as analytics buckets. A producer of daily
 * analytics emits one complete snapshot per contributing aggregate id; S7
 * keeps the newest snapshot per id, so a payment is never counted twice.
 * Payload biller ids are canonical lowercase UUIDs; the projection consumer
 * normalizes them defensively before storing.
 */
export const PAYMENT_ANALYTICS_AGGREGATE_TYPE = 'PaymentAnalytics';
export const PAYMENT_ANALYTICS_EVENT_TYPE = 'payment.analytics.recorded';
