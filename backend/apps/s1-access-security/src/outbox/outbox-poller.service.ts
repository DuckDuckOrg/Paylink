import { Injectable } from '@nestjs/common';
import type { OutboxEvent } from '@prisma/client';
import { OutboxEventRepository } from './repositories/outbox-event.repository';

/** Claims pending events for one relay worker using DB row locks. */
@Injectable()
export class OutboxPoller {
  constructor(private readonly events: OutboxEventRepository) {}

  nextBatch(
    size = 50,
    maxAttempts = 5,
    claimToken: string,
    now = new Date(),
  ): Promise<OutboxEvent[]> {
    return this.events.claimPending(size, maxAttempts, claimToken, now);
  }

  recoverStale(before: Date): Promise<number> {
    return this.events.recoverStaleProcessing(before);
  }
}
