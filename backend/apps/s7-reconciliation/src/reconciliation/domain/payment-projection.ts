/**
 * Discriminator for per-payment snapshots in `recon_projection`.
 *
 * Ordinary payment events keep their own aggregate type and are never parsed
 * as reconciliation snapshots. `aggregateId` identifies the payment, so S7 can
 * keep the newest snapshot per payment.
 */
export const PAYMENT_SNAPSHOT_AGGREGATE_TYPE = 'PaymentSnapshot';
export const PAYMENT_SNAPSHOT_EVENT_TYPE = 'payment.snapshot.recorded';
