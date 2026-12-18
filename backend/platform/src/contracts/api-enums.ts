export const ACTOR_TYPES = ['CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM'] as const;
export const BILLER_EVENT_STATUSES = ['RECEIVED', 'CONSUMED', 'IGNORED', 'DISCREPANCY'] as const;
export type BillerEventStatus = (typeof BILLER_EVENT_STATUSES)[number];
export const VERIFICATION_TIERS = ['BASIC', 'VERIFIED'] as const;
export const ACCOUNT_STATUSES = ['ACTIVE', 'BLOCKED'] as const;
export const BLOCK_SUBJECT_TYPES = ['CUSTOMER', 'AGENT'] as const;
export const NOTIFICATION_CHANNELS = ['SMS', 'PUSH'] as const;
export const NOTIFICATION_TASK_STATUSES = ['PENDING', 'SENT', 'UNDELIVERED'] as const;
export const PAYMENT_STATES = [
  'INITIATED',
  'FUNDSHELD',
  'SENTTOBILLER',
  'UNKNOWN',
  'PENDINGBATCH',
  'COMPLETED',
  'FAILED',
  'REFUNDREQUESTED',
  'REFUNDED',
  'REJECTED',
] as const;
export const LEDGER_TRANSACTION_TYPES = [
  'TOPUP',
  'HOLD',
  'HOLD_RELEASE',
  'SETTLEMENT',
  'FEE',
  'COMMISSION',
  'COMMISSION_REVERSAL',
  'REFUND',
] as const;
export const FEE_FORMULA_TYPES = ['FLAT', 'PERCENT_WITH_FLOOR', 'TIERED', 'ZERO'] as const;
export const PROMOTION_STATUSES = ['SCHEDULED', 'ACTIVE', 'ENDED', 'DISABLED'] as const;
export const BILLER_PROTOCOLS = ['REST_JSON', 'SOAP_XML', 'ASYNC_REST', 'CSV_BATCH'] as const;
export const SETTLEMENT_CYCLES = ['REAL_TIME', 'BATCH'] as const;
export const FIELD_DATA_TYPES = ['STRING', 'NUMBER', 'PHONE'] as const;
export const RECONCILIATION_RUN_STATUSES = ['RUNNING', 'COMPLETED', 'FAILED'] as const;
export const DISCREPANCY_TYPES = [
  'MISSING',
  'AMOUNT_MISMATCH',
  'STATUS_MISMATCH',
  'STALE_SUCCESS',
  'LATE_CAPTURE',
] as const;
export const DISCREPANCY_STATUSES = ['OPEN', 'RESOLVED'] as const;
export const STEP_UP_ACTIONS = [
  'REFUND_APPROVE',
  'REFUND_REJECT',
  'PAYMENT_RESOLVE',
  'ACCOUNT_BLOCK',
  'ACCOUNT_UNBLOCK',
  'CUSTOMER_VERIFY',
  'FEE_RULE_CREATE',
  'PROMOTION_CREATE',
  'PROMOTION_UPDATE',
  'LIMIT_RULE_CREATE',
] as const;
export const TOPUPNET_STATUSES = ['SUCCESS', 'FAILURE', 'PENDING'] as const;

/**
 * Payment outcomes the customer is told about. S3 publishes these to the
 * payment-results topic and S6 turns them into SMS + push tasks. An UNKNOWN
 * outcome sends the "sent, awaiting confirmation" message; the later
 * payment.resolved event sends the final success or failure message.
 */
export const PAYMENT_RESULT_EVENT_TYPES = [
  'payment.completed',
  'payment.failed',
  'payment.pending_batch',
  'payment.unknown',
  'payment.resolved',
  'payment.refunded',
] as const;
export type PaymentResultEventType = (typeof PAYMENT_RESULT_EVENT_TYPES)[number];
export const isPaymentResultEvent = (eventType: string): eventType is PaymentResultEventType =>
  (PAYMENT_RESULT_EVENT_TYPES as readonly string[]).includes(eventType);

/** Exact EGP decimal with two places. Never a JSON number. */
export const MONEY_EGP = /^\d{1,12}\.\d{2}$/;
