import { Injectable } from '@nestjs/common';
import { OutboxPort } from '../../payments/ports/outbox-port.port';
import {
  EscalationNotifier,
  type EscalationTicket,
} from '../../payments/ports/escalation-notifier.port';
import type { PaymentTransaction } from '../../payments/unit-of-work.port';

/**
 * Appends the `payment.escalated` event to S3's own outbox in the escalation
 * transaction. Delivery to support is S6's consumer, not a cross-service write.
 */
@Injectable()
export class OutboxEscalationNotifier extends EscalationNotifier {
  constructor(private readonly outbox: OutboxPort) {
    super();
  }

  async notifySupport(ticket: EscalationTicket, transaction?: PaymentTransaction): Promise<void> {
    await this.outbox.append(
      {
        eventType: 'payment.escalated',
        aggregateType: 'Payment',
        aggregateId: ticket.paymentRef,
        payload: {
          ticketId: ticket.ticketId,
          paymentRef: ticket.paymentRef,
          deadline: ticket.deadline.toISOString(),
          reason: ticket.reason,
        },
        occurredAt: ticket.createdAt,
      },
      transaction,
    );
  }
}
