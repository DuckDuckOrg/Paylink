import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export interface OutboxEventInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Prisma.InputJsonValue;
  paymentRef?: string;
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
      occurredAt: new Date(),
      status: 'PENDING',
      attempts: 0,
      ...(input.paymentRef ? { paymentRef: input.paymentRef } : {}),
    };
  }
}
