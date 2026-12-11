import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/**
 * Consumer-side dedupe. The processed row and the effect commit in one local
 * transaction: a redelivered event either sees both or neither, so a failed
 * effect is retried instead of being lost.
 *
 * shortcut: processed_event's primary key is event_id alone, so a second
 * consumer of the same event would collide; add UNIQUE(event_id, consumer)
 * when S6 gains a second consumer.
 */
export abstract class NotificationEventRepository {
  abstract handleOnce(
    eventId: string,
    consumer: string,
    task: Prisma.NotificationTaskCreateInput,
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
    task: Prisma.NotificationTaskCreateInput,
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
