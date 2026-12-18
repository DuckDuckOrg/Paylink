import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { OutboxService } from '../../outbox/outbox-service.service';
import { OtpEventPublisher, type OtpRequestedEvent } from '../ports/otp-event-publisher.port';
import type { AuthTransaction } from '../ports/unit-of-work.port';
import { PrismaAuthTransaction } from '../repositories/prisma-unit-of-work';

export const OTP_REQUESTED_EVENT = 'auth.otp.requested';

/**
 * Appends the OTP notification to S1's durable outbox in the same local tx as
 * the challenge/audit rows. The relay publishes it; login does not call Kafka.
 *
 * eventId is unique per outbox event (resend = new event). challengeId is the
 * business correlation id.
 */
@Injectable()
export class OutboxOtpEventPublisher extends OtpEventPublisher {
  constructor(private readonly outbox: OutboxService) {
    super();
  }

  async publishOtpRequested(
    event: OtpRequestedEvent,
    transaction?: AuthTransaction,
  ): Promise<void> {
    if (!(transaction instanceof PrismaAuthTransaction)) {
      throw new Error('OTP outbox publish requires an active S1 transaction');
    }
    const eventId = randomUUID();
    await this.outbox.append(
      {
        eventId,
        eventType: OTP_REQUESTED_EVENT,
        aggregateType: 'OtpChallenge',
        aggregateId: event.challengeId,
        payload: {
          schemaVersion: 1,
          eventId,
          eventType: OTP_REQUESTED_EVENT,
          correlationId: event.challengeId,
          actorId: event.actorId,
          challengeId: event.challengeId,
          purpose: event.purpose,
          action: event.action ?? null,
          channel: event.channel,
          otp: event.otp,
          expiresAt: event.expiresAt.toISOString(),
          ...(event.recipientAddress ? { recipientAddress: event.recipientAddress } : {}),
        },
        occurredAt: new Date(),
      },
      transaction.client as Prisma.TransactionClient,
    );
  }
}
