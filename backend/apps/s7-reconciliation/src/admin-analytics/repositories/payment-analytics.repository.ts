import { Injectable } from '@nestjs/common';
import type { Prisma, ReconProjection } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { PaymentAnalyticsRow } from '../domain/payment-analytics-row';

export interface ReconProjectionEvent {
  aggregateType: string;
  aggregateId: string;
  eventId: string;
  eventType: string;
  payload: Prisma.InputJsonValue;
  occurredAt: Date;
  asOf: Date;
}

/** S7 reads only its own projection; it never reads S3 or S2 tables. */
@Injectable()
export abstract class PaymentAnalyticsRepository {
  abstract aggregateDaily(date: Date, billerId: string): Promise<PaymentAnalyticsRow[]>;
  abstract findById(id: string): Promise<ReconProjection | null>;
  abstract append(event: ReconProjectionEvent): Promise<void>;
  /** Appends and claims `(eventId, consumer)` in one transaction; false if claimed before. */
  abstract appendOnce(event: ReconProjectionEvent, consumer: string): Promise<boolean>;
  abstract findRange(from: Date, to: Date): Promise<ReconProjectionEvent[]>;
}

@Injectable()
export class PrismaPaymentAnalyticsRepository extends PaymentAnalyticsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async aggregateDaily(date: Date, billerId: string): Promise<PaymentAnalyticsRow[]> {
    const from = new Date(date);
    from.setUTCHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setUTCDate(to.getUTCDate() + 1);

    const projections = await this.prisma.reconProjection.findMany({
      where: {
        aggregateType: 'Payment',
        occurredAt: { gte: from, lt: to },
        payload: { path: ['billerId'], equals: billerId },
      },
      orderBy: { occurredAt: 'asc' },
    });

    const buckets = new Map<string, PaymentAnalyticsRow>();
    for (const projection of projections) {
      const row = PaymentAnalyticsRow.parse(projection.payload);
      const current = buckets.get(row.state);
      buckets.set(row.state, current ? current.plus(row) : row);
    }

    return [...buckets.values()].sort((left, right) => left.state.localeCompare(right.state));
  }

  findById(id: string): Promise<ReconProjection | null> {
    return this.prisma.reconProjection.findUnique({ where: { projectionId: id } });
  }

  async append(event: ReconProjectionEvent): Promise<void> {
    try {
      await this.prisma.reconProjection.create({ data: event });
    } catch (error) {
      // Unique (aggregate_type, aggregate_id, event_id): a redelivered event
      // is already projected and must not be written twice.
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        return;
      }
      throw error;
    }
  }

  async appendOnce(event: ReconProjectionEvent, consumer: string): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.processedEvent.create({ data: { eventId: event.eventId, consumer } });
        await tx.reconProjection.create({ data: event });
      });
      return true;
    } catch (error) {
      // The claim row and the projection commit together, so a redelivery
      // fails the claim first and never writes a second row.
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        return false;
      }
      throw error;
    }
  }

  findRange(from: Date, to: Date): Promise<ReconProjectionEvent[]> {
    return this.prisma.reconProjection.findMany({
      where: { occurredAt: { gte: from, lt: to } },
      orderBy: { occurredAt: 'asc' },
    });
  }
}
