import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export interface OutboxEventInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Prisma.InputJsonValue;
  /** The business instant of the change; defaults to now for ad-hoc events. */
  occurredAt?: Date;
}

/** Builds a pending outbox row; the caller persists it in the business transaction. */
@Injectable()
export class OutboxEventFactory {
  create(input: OutboxEventInput): Prisma.OutboxEventCreateInput {
    return {
      eventId: randomUUID(),
      eventType: input.eventType,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      payload: input.payload,
      occurredAt: input.occurredAt ?? new Date(),
      status: 'PENDING',
      attempts: 0,
    };
  }
}
