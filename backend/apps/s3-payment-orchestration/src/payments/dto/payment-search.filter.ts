import type { PAYMENT_STATES } from '@paylink/platform';
import type { OwnerScope } from '../domain/payment-access';
import type { PaymentCursorPosition } from '../domain/payment-cursor';

/** Diagram: PaymentSearchFilter. Mapped to Prisma by PaymentRepository.search. */
export interface PaymentSearchFilter {
  paymentRef?: string;
  customerId?: string;
  agentId?: string;
  billerId?: string;
  state?: (typeof PAYMENT_STATES)[number];
  from?: Date;
  to?: Date;
  after?: PaymentCursorPosition;
  ownerActor?: OwnerScope;
  limit?: number;
}
