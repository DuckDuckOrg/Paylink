import type { PaymentView } from '../domain/payment-view';
import type { BillerPaymentResult } from './biller-integration-port.port';

export interface ApplyResultCommand {
  paymentRef: string;
  /** `null` means the batch deadline passed with no result file (T14). */
  result: BillerPaymentResult | null;
  /** Biller event id; a redelivery of the same id has one effect. */
  eventId?: string;
  now?: Date;
}

/**
 * Applies one normalized biller answer to a payment with compare-and-set:
 * T10/T11 for Unknown and T12/T13/T14 for PendingBatch. It never invents a
 * result and never releases funds without an explicit failure answer.
 */
export abstract class PaymentResultPort {
  abstract applyResult(command: ApplyResultCommand): Promise<PaymentView>;
}
