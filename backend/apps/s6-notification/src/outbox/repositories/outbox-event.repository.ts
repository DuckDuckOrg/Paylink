import { Injectable } from '@nestjs/common';
import type { OutboxEvent, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class OutboxEventRepository {
  abstract findById(id: string): Promise<OutboxEvent | null>;
  abstract findMany(args?: Prisma.OutboxEventFindManyArgs): Promise<OutboxEvent[]>;
  abstract create(data: Prisma.OutboxEventCreateInput): Promise<OutboxEvent>;
  abstract findPending(limit: number): Promise<OutboxEvent[]>;
  abstract markPublished(eventId: string, publishedAt: Date): Promise<void>;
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

  findById(id: string): Promise<OutboxEvent | null> {
    return this.prisma.outboxEvent.findUnique({ where: { eventId: id } });
  }

  findMany(args?: Prisma.OutboxEventFindManyArgs): Promise<OutboxEvent[]> {
    return this.prisma.outboxEvent.findMany(args);
  }

  create(data: Prisma.OutboxEventCreateInput): Promise<OutboxEvent> {
    return this.prisma.outboxEvent.create({ data });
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

  async markAttempt(
    eventId: string,
    attempts: number,
    status: 'PENDING' | 'FAILED',
  ): Promise<void> {
    await this.prisma.outboxEvent.update({
      where: { eventId },
      data: { attempts, status },
    });
  }
}
