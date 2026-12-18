import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuditPort } from './ports/audit-port.port';
import { EscalationNotifier, type EscalationTicket } from './ports/escalation-notifier.port';
import { PaymentUnitOfWork, type PaymentTransaction } from './unit-of-work.port';

const SYSTEM_ACTOR_ID = '00000000-0000-4000-8000-000000000000';

/**
 * Records one support escalation: an S3 audit row plus an outbox event for S6.
 * Both commit together; a notifier failure rolls the audit row back. When the
 * caller already owns a transaction (T14), the same work joins it.
 */
@Injectable()
export class EscalationService {
  constructor(
    private readonly audit: AuditPort,
    private readonly notifications: EscalationNotifier,
    private readonly unitOfWork: PaymentUnitOfWork,
  ) {}

  async escalate(
    paymentRef: string,
    deadline: Date,
    reason: string,
    now = new Date(),
    transaction?: PaymentTransaction,
  ): Promise<EscalationTicket> {
    const ticket: EscalationTicket = {
      ticketId: randomUUID(),
      paymentRef,
      deadline,
      reason: reason.slice(0, 255),
      createdAt: now,
    };

    const write = async (tx: PaymentTransaction): Promise<void> => {
      await this.audit.record(
        {
          actorType: 'SYSTEM',
          actorId: SYSTEM_ACTOR_ID,
          actorLabel: 'SYSTEM',
          action: 'PAYMENT_ESCALATED',
          entityType: 'Payment',
          entityId: paymentRef,
          paymentRef,
          reason: ticket.reason,
          occurredAt: now,
        },
        tx,
      );
      await this.notifications.notifySupport(ticket, tx);
    };

    if (transaction) {
      await write(transaction);
    } else {
      await this.unitOfWork.run(write);
    }
    return ticket;
  }
}
