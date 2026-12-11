import { Injectable } from '@nestjs/common';
import { OutboxEventRepository } from './repositories/outbox-event.repository';

/** Publish bookkeeping for the relay; the row itself is the durable record. */
@Injectable()
export class OutboxService {
  constructor(private readonly events: OutboxEventRepository) {}

  markPublished(eventId: string): Promise<void> {
    return this.events.markPublished(eventId, new Date());
  }

  markAttempt(eventId: string, attempts: number): Promise<void> {
    return this.events.markAttempt(eventId, attempts, attempts >= 5 ? 'FAILED' : 'PENDING');
  }
}
