import { Injectable } from '@nestjs/common';
import type { OutboxEvent } from '@prisma/client';
import { OutboxEventRepository } from './repositories/outbox-event.repository';

/** Reads the oldest pending events first; sequence order is the delivery order. */
@Injectable()
export class OutboxPoller {
  constructor(private readonly events: OutboxEventRepository) {}

  nextBatch(size = 50): Promise<OutboxEvent[]> {
    return this.events.findPending(size);
  }
}
