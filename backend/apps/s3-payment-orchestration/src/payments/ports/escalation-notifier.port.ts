import type { PaymentTransaction } from '../unit-of-work.port';

export interface EscalationTicket {
  ticketId: string;
  paymentRef: string;
  deadline: Date;
  reason: string;
  createdAt: Date;
}

/**
 * Delivers an escalation to support. S3 owns the ticket and the outbox event;
 * S6 owns the actual notification, so this port only appends to S3's outbox.
 */
export abstract class EscalationNotifier {
  abstract notifySupport(ticket: EscalationTicket, transaction?: PaymentTransaction): Promise<void>;
}
