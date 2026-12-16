import { Injectable } from '@nestjs/common';
import type { OutboxEvent, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface OutboxStats {
  pending: number;
  processing: number;
  published: number;
  failed: number;
  oldestPendingAgeMs: number;
}

/** S1 outbox row lives in s1_access and is written in the same local tx as auth state. */
export abstract class OutboxEventRepository {
  abstract append(
    data: Prisma.OutboxEventCreateInput,
    transaction?: Prisma.TransactionClient,
  ): Promise<OutboxEvent>;
  abstract claimPending(
    limit: number,
    maxAttempts: number,
    claimToken: string,
    now: Date,
  ): Promise<OutboxEvent[]>;
  abstract recoverStaleProcessing(before: Date): Promise<number>;
  abstract renewLease(eventId: string, claimToken: string, now: Date): Promise<boolean>;
  abstract redactPayload(eventId: string, keys: string[]): Promise<boolean>;
  abstract stats(now: Date): Promise<OutboxStats>;
  abstract markPublished(eventId: string, publishedAt: Date, claimToken: string): Promise<boolean>;
  abstract markAttempt(
    eventId: string,
    attempts: number,
    status: 'PENDING' | 'FAILED',
    claimToken: string,
    lastError?: string,
  ): Promise<boolean>;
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
    const client = (transaction ?? this.prisma) as Prisma.TransactionClient;
    return client.outboxEvent.create({ data });
  }

  async claimPending(
    limit: number,
    maxAttempts: number,
    claimToken: string,
    now: Date,
  ): Promise<OutboxEvent[]> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<OutboxEvent[]>`
        SELECT event_id as "eventId", sequence_no as "sequenceNo", event_type as "eventType",
               aggregate_type as "aggregateType", aggregate_id as "aggregateId", payload,
               occurred_at as "occurredAt", published_at as "publishedAt", locked_at as "lockedAt",
               claim_token as "claimToken", last_error as "lastError", status, attempts
        FROM "s1_access"."outbox_event"
        WHERE status = 'PENDING' AND attempts < ${maxAttempts}
        ORDER BY sequence_no ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}
      `;
      if (rows.length === 0) return [];
      const ids = rows.map((r) => r.eventId);
      await tx.outboxEvent.updateMany({
        where: { eventId: { in: ids }, status: 'PENDING' as any },
        data: { status: 'PROCESSING' as any, lockedAt: now, claimToken },
      });
      return rows.map((r) => ({ ...r, status: 'PROCESSING' as any, lockedAt: now, claimToken }));
    });
  }

  async recoverStaleProcessing(before: Date): Promise<number> {
    const result = await this.prisma.outboxEvent.updateMany({
      where: {
        status: 'PROCESSING' as any,
        OR: [{ lockedAt: { lt: before } }, { lockedAt: null }],
      },
      data: { status: 'PENDING' as any, claimToken: null, lockedAt: null },
    });
    return result.count;
  }

  async renewLease(eventId: string, claimToken: string, now: Date): Promise<boolean> {
    const result = await this.prisma.outboxEvent.updateMany({
      where: { eventId, status: 'PROCESSING' as any, claimToken },
      data: { lockedAt: now },
    });
    return result.count === 1;
  }

  async redactPayload(eventId: string, keys: string[]): Promise<boolean> {
    const row = await this.prisma.outboxEvent.findUnique({ where: { eventId } });
    if (!row || row.status === ('PROCESSING' as any)) return false;
    const payload = { ...(row.payload as Record<string, unknown>) };
    let changed = false;
    for (const key of keys) {
      if (key in payload) {
        delete payload[key];
        changed = true;
      }
    }
    if (!changed) return true;
    const result = await this.prisma.outboxEvent.updateMany({
      where: { eventId, status: row.status },
      data: { payload: payload as any },
    });
    return result.count === 1;
  }

  async stats(now: Date): Promise<OutboxStats> {
    const [counts, oldest] = await Promise.all([
      this.prisma.outboxEvent.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.outboxEvent.findFirst({
        where: { status: 'PENDING' as any },
        orderBy: { sequenceNo: 'asc' },
        select: { occurredAt: true },
      }),
    ]);
    const count = (status: string): number =>
      counts.find((row) => row.status === status)?._count._all ?? 0;
    return {
      pending: count('PENDING'),
      processing: count('PROCESSING'),
      published: count('PUBLISHED'),
      failed: count('FAILED'),
      oldestPendingAgeMs: oldest ? Math.max(0, now.getTime() - oldest.occurredAt.getTime()) : 0,
    };
  }

  async markPublished(eventId: string, publishedAt: Date, claimToken: string): Promise<boolean> {
    const result = await this.prisma.outboxEvent.updateMany({
      where: { eventId, status: 'PROCESSING' as any, claimToken },
      data: {
        status: 'PUBLISHED' as any,
        publishedAt,
        lockedAt: null,
        claimToken: null,
        lastError: null,
      },
    });
    return result.count === 1;
  }

  async markAttempt(
    eventId: string,
    attempts: number,
    status: 'PENDING' | 'FAILED',
    claimToken: string,
    lastError?: string,
  ): Promise<boolean> {
    const result = await this.prisma.outboxEvent.updateMany({
      where: { eventId, status: 'PROCESSING' as any, claimToken },
      data: {
        attempts,
        status: status as any,
        lockedAt: null,
        claimToken: null,
        lastError: (lastError ?? null)?.slice(0, 500) as any,
      },
    });
    return result.count === 1;
  }
}
