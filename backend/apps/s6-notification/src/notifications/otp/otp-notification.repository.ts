import { Injectable } from '@nestjs/common';
import { Prisma, type NotificationChannel } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { OTP_REQUESTED_EVENT } from './otp-event';

/** An in-flight attempt holds the task for this long, then a redelivery may retry. */
export const OTP_ATTEMPT_LEASE_MS = 30_000;

export interface OtpClaim {
  eventId: string;
  consumer: string;
  channel: NotificationChannel;
  maxAttempts: number;
  notificationId: string;
  attemptNo: number;
}

export type OtpClaimResult =
  { state: 'done' } | { state: 'exhausted' } | { state: 'attempt'; claim: OtpClaim };

/**
 * OTP delivery ledger. The OTP itself never enters the database: the task only
 * records the event, channel, attempts and terminal status.
 */
export abstract class OtpNotificationRepository {
  abstract begin(
    eventId: string,
    consumer: string,
    channel: NotificationChannel,
    maxAttempts: number,
    ownerId: string,
  ): Promise<OtpClaimResult>;
  abstract markSent(claim: OtpClaim, providerMessageId?: string): Promise<void>;
  abstract markFailed(claim: OtpClaim, errorCode: string): Promise<{ terminal: boolean }>;
  abstract markSkipped(
    eventId: string,
    consumer: string,
    channel: NotificationChannel,
    reason: string,
    ownerId: string,
  ): Promise<void>;
  abstract recordDeadLetter(input: {
    consumer: string;
    topic: string;
    messageKey?: string;
    eventId?: string;
    reason: string;
  }): Promise<void>;
}

@Injectable()
export class PrismaOtpNotificationRepository extends OtpNotificationRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  private dedupKey(eventId: string, channel: string): string {
    return `otp:${eventId}:${channel}`;
  }

  private complete(
    tx: Prisma.TransactionClient,
    eventId: string,
    consumer: string,
  ): Promise<unknown> {
    return tx.processedEvent.createMany({ data: [{ eventId, consumer }], skipDuplicates: true });
  }

  async begin(
    eventId: string,
    consumer: string,
    channel: NotificationChannel,
    maxAttempts: number,
    ownerId: string,
  ): Promise<OtpClaimResult> {
    for (let retry = 0; ; retry += 1) {
      try {
        return await this.beginOnce(eventId, consumer, channel, maxAttempts, ownerId);
      } catch (error) {
        // Two replicas can race the task upsert; the loser retries and finds it.
        if (
          retry < 2 &&
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          continue;
        }
        throw error;
      }
    }
  }

  private beginOnce(
    eventId: string,
    consumer: string,
    channel: NotificationChannel,
    maxAttempts: number,
    ownerId: string,
  ): Promise<OtpClaimResult> {
    return this.prisma.$transaction(async (tx) => {
      const processed = await tx.processedEvent.findUnique({
        where: { eventId_consumer: { eventId, consumer } },
      });
      if (processed) return { state: 'done' };

      const dedupKey = this.dedupKey(eventId, channel);
      const task = await tx.notificationTask.upsert({
        where: { dedupKey },
        update: {},
        create: {
          ownerId,
          eventKey: OTP_REQUESTED_EVENT,
          channel,
          dedupKey,
          status: 'PENDING',
          attempts: 0,
          nextDueAt: new Date(),
        },
      });

      if (task.status !== 'PENDING') {
        await this.complete(tx, eventId, consumer);
        return { state: 'done' };
      }

      if (task.attempts >= maxAttempts) {
        await tx.notificationTask.update({
          where: { notificationId: task.notificationId },
          data: { status: 'UNDELIVERED' },
        });
        await this.complete(tx, eventId, consumer);
        return { state: 'exhausted' };
      }

      // Compare-and-set plus an in-flight lease: only one replica may own this
      // attempt. A crashed worker's lease expires and a redelivery may retry.
      const now = new Date();
      const claimed = await tx.notificationTask.updateMany({
        where: {
          notificationId: task.notificationId,
          status: 'PENDING',
          attempts: task.attempts,
          nextDueAt: { lte: now },
        },
        data: {
          attempts: { increment: 1 },
          nextDueAt: new Date(now.getTime() + OTP_ATTEMPT_LEASE_MS),
        },
      });
      if (claimed.count !== 1) return { state: 'done' };

      return {
        state: 'attempt',
        claim: {
          eventId,
          consumer,
          channel,
          maxAttempts,
          notificationId: task.notificationId,
          attemptNo: task.attempts + 1,
        },
      };
    });
  }

  async markSent(claim: OtpClaim, _providerMessageId?: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.notificationTask.update({
        where: { notificationId: claim.notificationId },
        data: { status: 'SENT', deliveredAt: now },
      });
      await tx.notificationDelivery.create({
        data: {
          notificationId: claim.notificationId,
          channel: claim.channel,
          attemptNo: claim.attemptNo,
          providerStatus: 'ACCEPTED',
          attemptedAt: now,
          deliveredAt: now,
        },
      });
      await this.complete(tx, claim.eventId, claim.consumer);
    });
  }

  async markFailed(claim: OtpClaim, errorCode: string): Promise<{ terminal: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      await tx.notificationDelivery.create({
        data: {
          notificationId: claim.notificationId,
          channel: claim.channel,
          attemptNo: claim.attemptNo,
          errorCode: errorCode.slice(0, 40),
          attemptedAt: new Date(),
        },
      });
      const task = await tx.notificationTask.findUniqueOrThrow({
        where: { notificationId: claim.notificationId },
      });
      if (task.attempts >= claim.maxAttempts) {
        await tx.notificationTask.update({
          where: { notificationId: claim.notificationId },
          data: { status: 'UNDELIVERED' },
        });
        await this.complete(tx, claim.eventId, claim.consumer);
        return { terminal: true };
      }
      // Not enforced yet without a due-task worker; kept for operational visibility.
      await tx.notificationTask.update({
        where: { notificationId: claim.notificationId },
        data: { nextDueAt: new Date(Date.now() + 1000 * 2 ** task.attempts) },
      });
      return { terminal: false };
    });
  }

  async recordDeadLetter(input: {
    consumer: string;
    topic: string;
    messageKey?: string;
    eventId?: string;
    reason: string;
  }): Promise<void> {
    await this.prisma.deadLetterEvent.create({
      data: {
        consumer: input.consumer,
        topic: input.topic.slice(0, 120),
        messageKey: input.messageKey?.slice(0, 120),
        eventId: input.eventId,
        reason: input.reason.slice(0, 120),
      },
    });
  }

  async markSkipped(
    eventId: string,
    consumer: string,
    channel: NotificationChannel,
    reason: string,
    ownerId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.notificationTask.upsert({
        where: { dedupKey: this.dedupKey(eventId, channel) },
        update: { status: 'UNDELIVERED' },
        create: {
          ownerId,
          eventKey: OTP_REQUESTED_EVENT,
          channel,
          dedupKey: this.dedupKey(eventId, channel),
          status: 'UNDELIVERED',
          attempts: 0,
          nextDueAt: new Date(),
        },
      });
      await tx.notificationDelivery.create({
        data: {
          notificationId: (
            await tx.notificationTask.findUniqueOrThrow({
              where: { dedupKey: this.dedupKey(eventId, channel) },
            })
          ).notificationId,
          channel,
          attemptNo: 0,
          errorCode: reason.slice(0, 40),
          attemptedAt: new Date(),
        },
      });
      await this.complete(tx, eventId, consumer);
    });
  }
}
