import type { PAYMENT_STATES } from '@paylink/platform';

/** Diagram: PaymentSearchFilter. Mapped to Prisma by PaymentRepository.search. */
export interface PaymentSearchFilter {
  paymentRef?: string;
  customerId?: string;
  agentId?: string;
  billerId?: string;
  state?: (typeof PAYMENT_STATES)[number];
  from?: Date;
  to?: Date;
  cursor?: string;
  limit?: number;
}
