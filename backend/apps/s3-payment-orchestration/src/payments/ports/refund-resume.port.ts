import { RefundIntent } from '../repositories/refund-recovery.repository';

export interface RefundCredit {
  ledgerTransactionId: string;
}

/**
 * Credits the refund through S2. The caller passes the refundRequestId as the
 * ledger idempotency key, so a retried recovery never credits twice.
 */
export abstract class RefundResumePort {
  abstract credit(intent: RefundIntent): Promise<RefundCredit>;
}
