import { Injectable } from '@nestjs/common';
import { Outbox } from '@nestjs/outbox';
import type { Prisma } from '@prisma/client';
import { OtpEventPublisher, type OtpRequestedEvent } from '../ports/otp-event-publisher.port';
import type { AuthTransaction } from '../ports/unit-of-work.port';
import { PrismaAuthTransaction } from '../repositories/prisma-unit-of-work';

export const OTP_REQUESTED_EVENT = 'auth.otp.requested';

/**
 * Appends the OTP notification to S1's transactional outbox. The outbox relay,
 * not the login request, delivers it to the Notification Subsystem.
 */
@Injectable()
export class OutboxOtpEventPublisher extends OtpEventPublisher {
  constructor(private readonly outbox: Outbox<Prisma.TransactionClient>) {
    super();
  }

  async publishOtpRequested(
    event: OtpRequestedEvent,
    transaction?: AuthTransaction,
  ): Promise<void> {
    const client =
      transaction instanceof PrismaAuthTransaction
        ? transaction.client
        : (undefined as unknown as Prisma.TransactionClient);

    await this.outbox.add(client, {
      topic: 'paylink.notifications',
      key: event.actorId,
      headers: { eventType: OTP_REQUESTED_EVENT },
      payload: {
        eventType: OTP_REQUESTED_EVENT,
        actorId: event.actorId,
        challengeId: event.challengeId,
        purpose: event.purpose,
        action: event.action,
        channel: event.channel,
        otp: event.otp,
        expiresAt: event.expiresAt.toISOString(),
      },
    });
  }
}
