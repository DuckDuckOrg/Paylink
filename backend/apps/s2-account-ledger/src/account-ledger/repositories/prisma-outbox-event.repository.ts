import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { OutboxEvent, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { S2OutboxEventRepository, S2OutboxRecord } from '../ports/outbox-event.repository';

@Injectable()
export class PrismaS2OutboxEventRepository extends S2OutboxEventRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  append(record: S2OutboxRecord, tx?: Prisma.TransactionClient): Promise<OutboxEvent> {
    const client = (tx ?? this.prisma) as Prisma.TransactionClient;
    return client.outboxEvent.create({
      data: {
        eventId: randomUUID(),
        eventType: record.eventType,
        aggregateType: record.aggregateType,
        aggregateId: record.aggregateId,
        payload: record.payload,
        occurredAt: record.occurredAt,
        status: 'PENDING',
        attempts: 0,
      },
    });
  }
}
