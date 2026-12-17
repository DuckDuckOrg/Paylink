import { Injectable, InternalServerErrorException } from '@nestjs/common';
import type { Prisma, ReconProjection } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { PaymentAnalyticsRow } from '../domain/payment-analytics-row';
import {
  PAYMENT_ANALYTICS_AGGREGATE_TYPE,
  PAYMENT_ANALYTICS_EVENT_TYPE,
} from '../domain/payment-analytics-projection';

export interface ReconProjectionEvent {
  aggregateType: string;
  aggregateId: string;
  eventId: string;
  eventType: string;
  payload: Prisma.InputJsonValue;
  occurredAt: Date;
  asOf: Date;
}

/** Daily aggregate plus the projection watermark it was read at. */
export interface DailyPaymentAnalytics {
  rows: PaymentAnalyticsRow[];
  /** Newest projection write time for the selected records, null when empty. */
  asOf: Date | null;
  /** Ingestion delay of the newest projection, in seconds. */
  lagSeconds: number | null;
}

/** S7 reads only its own projection; it never reads S3 or S2 tables. */
@Injectable()
export abstract class PaymentAnalyticsRepository {
  abstract aggregateDaily(from: Date, to: Date, billerId?: string): Promise<DailyPaymentAnalytics>;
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

  async aggregateDaily(from: Date, to: Date, billerId?: string): Promise<DailyPaymentAnalytics> {
    const normalizedBillerId = billerId?.toLowerCase();
    const projections = await this.prisma.reconProjection.findMany({
      where: {
        aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
        eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
        occurredAt: { gte: from, lt: to },
        ...(normalizedBillerId
          ? { payload: { path: ['billerId'], equals: normalizedBillerId } }
          : {}),
      },
      select: {
        projectionId: true,
        aggregateId: true,
        payload: true,
        occurredAt: true,
        asOf: true,
      },
      orderBy: [{ asOf: 'asc' }, { projectionId: 'asc' }],
    });

    // One contribution per aggregate: the newest written snapshot wins, so
    // repeated records for the same payment cannot double count. Newest means
    // (asOf, projectionId), not event time: a late correction may carry an
    // older occurredAt but is still the current snapshot.
    const latest = new Map<string, (typeof projections)[number]>();
    for (const projection of projections) {
      latest.set(projection.aggregateId, projection);
    }

    let newest: (typeof projections)[number] | undefined;
    for (const projection of latest.values()) {
      if (
        !newest ||
        projection.asOf > newest.asOf ||
        (projection.asOf.getTime() === newest.asOf.getTime() &&
          projection.projectionId > newest.projectionId)
      ) {
        newest = projection;
      }
    }

    const buckets = new Map<string, PaymentAnalyticsRow>();
    for (const projection of latest.values()) {
      let row: PaymentAnalyticsRow;
      try {
        row = PaymentAnalyticsRow.parse(projection.payload);
      } catch {
        // Fail loud with a named cause; never drop a financial record silently.
        throw new InternalServerErrorException('Payment analytics projection is invalid');
      }
      const key = `${row.billerId}:${row.state}`;
      const current = buckets.get(key);
      buckets.set(key, current ? current.plus(row) : row);
    }

    return {
      rows: [...buckets.values()].sort(
        (left, right) =>
          left.billerId.localeCompare(right.billerId) || left.state.localeCompare(right.state),
      ),
      asOf: newest?.asOf ?? null,
      lagSeconds: newest
        ? Math.max(0, Math.floor((newest.asOf.getTime() - newest.occurredAt.getTime()) / 1000))
        : null,
    };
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
