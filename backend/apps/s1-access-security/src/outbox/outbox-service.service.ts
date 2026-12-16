import { Injectable } from '@nestjs/common';
import type { OutboxEvent, Prisma } from '@prisma/client';
import { OutboxEventRepository, OutboxStats } from './repositories/outbox-event.repository';

export interface OutboxRecord {
  eventId: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: unknown;
  occurredAt: Date;
}

/** Append inside the business transaction; delivery is the relay's job. */
@Injectable()
export class OutboxService {
  constructor(private readonly events: OutboxEventRepository) {}

  append(record: OutboxRecord, transaction?: Prisma.TransactionClient): Promise<OutboxEvent> {
    return this.events.append(
      {
        eventId: record.eventId,
        eventType: record.eventType,
        aggregateType: record.aggregateType,
        aggregateId: record.aggregateId,
        payload: record.payload as Prisma.InputJsonValue,
        occurredAt: record.occurredAt,
        status: 'PENDING' as any,
        attempts: 0,
      } as any,
      transaction,
    );
  }

  renewLease(eventId: string, claimToken: string, now = new Date()): Promise<boolean> {
    return this.events.renewLease(eventId, claimToken, now);
  }

  /** Removes sensitive fields after delivery/terminal failure; event metadata stays. */
  redactPayload(eventId: string, keys: string[]): Promise<boolean> {
    return this.events.redactPayload(eventId, keys);
  }

  stats(now = new Date()): Promise<OutboxStats> {
    return this.events.stats(now);
  }

  markPublished(eventId: string, claimToken: string): Promise<boolean> {
    return this.events.markPublished(eventId, new Date(), claimToken);
  }

  markAttempt(
    eventId: string,
    attempts: number,
    maxAttempts: number,
    claimToken: string,
    lastError?: string,
  ): Promise<boolean> {
    return this.events.markAttempt(
      eventId,
      attempts,
      attempts >= maxAttempts ? 'FAILED' : 'PENDING',
      claimToken,
      lastError,
    );
  }
}
