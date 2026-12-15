import { Injectable } from '@nestjs/common';
import type { OutboxEvent, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/**
 * The outbox row is written in the same local transaction as the payment or
 * refund change, then relayed by this service.
 */
export abstract class OutboxEventRepository {
  abstract append(
    data: Prisma.OutboxEventCreateInput,
    transaction?: Prisma.TransactionClient,
  ): Promise<OutboxEvent>;
  abstract create(
    data: Prisma.OutboxEventCreateInput,
    transaction?: Prisma.TransactionClient,
  ): Promise<OutboxEvent>;
  abstract findPending(limit: number): Promise<OutboxEvent[]>;
  abstract markPublished(eventId: string, publishedAt: Date): Promise<void>;
  abstract markFailed(eventId: string, attempts: number): Promise<void>;
  abstract markAttempt(
    eventId: string,
    attempts: number,
    status: 'PENDING' | 'FAILED',
  ): Promise<void>;
}

@Injectable()
export class PrismaOutboxEventRepository extends OutboxEventRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  append(
    data: Prisma.OutboxEventCreateInput,
    transaction?: Prisma.TransactionClient,
  ): Promise<OutboxEvent> {
    return this.create(data, transaction);
  }

  create(
    data: Prisma.OutboxEventCreateInput,
    transaction?: Prisma.TransactionClient,
  ): Promise<OutboxEvent> {
    return (transaction ?? this.prisma).outboxEvent.create({ data });
  }

  findPending(limit: number): Promise<OutboxEvent[]> {
    return this.prisma.outboxEvent.findMany({
      where: { status: 'PENDING' },
      orderBy: { sequenceNo: 'asc' },
      take: limit,
    });
  }

  async markPublished(eventId: string, publishedAt: Date): Promise<void> {
    await this.prisma.outboxEvent.update({
      where: { eventId },
      data: { status: 'PUBLISHED', publishedAt },
    });
  }

  async markFailed(eventId: string, attempts: number): Promise<void> {
    await this.prisma.outboxEvent.update({
      where: { eventId },
      data: { attempts, status: 'FAILED' },
    });
  }

  markAttempt(eventId: string, attempts: number, status: 'PENDING' | 'FAILED'): Promise<void> {
    return status === 'FAILED'
      ? this.markFailed(eventId, attempts)
      : this.prisma.outboxEvent
          .update({ where: { eventId }, data: { attempts, status } })
          .then(() => undefined);
  }
}
