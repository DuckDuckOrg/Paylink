import { Injectable } from '@nestjs/common';
import type { OutboxEvent, Prisma } from '@prisma/client';
import { OutboxEventFactory, OutboxEventInput } from './outbox-event-factory.service';
import { OutboxEventRepository } from './repositories/outbox-event.repository';

/** Append inside the business transaction; delivery is the relay's job. */
@Injectable()
export class OutboxService {
  constructor(
    private readonly events: OutboxEventRepository,
    private readonly factory: OutboxEventFactory,
  ) {}

  append(input: OutboxEventInput, transaction?: Prisma.TransactionClient): Promise<OutboxEvent> {
    return this.events.create(this.factory.create(input), transaction);
  }

  markPublished(eventId: string): Promise<void> {
    return this.events.markPublished(eventId, new Date());
  }

  markAttempt(eventId: string, attempts: number): Promise<void> {
    return this.events.markAttempt(eventId, attempts, attempts >= 5 ? 'FAILED' : 'PENDING');
  }
}
