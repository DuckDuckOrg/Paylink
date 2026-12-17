import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { NotificationChannel, NotificationTaskStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface NotificationTaskInput {
  paymentRef?: string;
  ownerId?: string | null;
  eventKey: string;
  channel: NotificationChannel;
  dedupKey: string;
  status: NotificationTaskStatus;
  nextDueAt: Date;
}

/**
 * Consumer-side dedupe. The processed row and the effect commit in one local
 * transaction: a redelivered event either sees both or neither, so a failed
 * effect is retried instead of being lost.
 */
export abstract class NotificationEventRepository {
  abstract handleOnce(
    eventId: string,
    consumer: string,
    task: NotificationTaskInput,
  ): Promise<boolean>;
}

@Injectable()
export class PrismaNotificationEventRepository extends NotificationEventRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async handleOnce(
    eventId: string,
    consumer: string,
    task: NotificationTaskInput,
  ): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.processedEvent.create({ data: { eventId, consumer } });
        await tx.notificationTask.create({ data: task });
      });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return false;
      }
      throw error;
    }
  }
}
