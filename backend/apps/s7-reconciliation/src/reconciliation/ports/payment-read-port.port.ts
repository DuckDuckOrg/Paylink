import type { PaymentSnapshot } from '../domain/settlement';

/** Read-only payment view for reconciliation. Backed by S7's own projection. */
export abstract class PaymentReadPort {
  abstract findByDate(from: Date, to: Date, billerId?: string): Promise<PaymentSnapshot[]>;
  abstract findByRef(paymentRef: string): Promise<PaymentSnapshot | null>;
}
