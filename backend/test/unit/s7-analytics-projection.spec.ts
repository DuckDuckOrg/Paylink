import { InternalServerErrorException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaPaymentAnalyticsRepository } from '../../apps/s7-reconciliation/src/admin-analytics/repositories/payment-analytics.repository';
import {
  PAYMENT_ANALYTICS_AGGREGATE_TYPE,
  PAYMENT_ANALYTICS_EVENT_TYPE,
} from '../../apps/s7-reconciliation/src/admin-analytics/domain/payment-analytics-projection';
import type { PrismaService } from '../../apps/s7-reconciliation/src/database/prisma.service';

interface ProjectionRow {
  projectionId: string;
  aggregateType: string;
  aggregateId: string;
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  occurredAt: Date;
  asOf: Date;
}

const payload = (overrides: Record<string, unknown> = {}) => ({
  billerId: randomUUID(),
  state: 'COMPLETED',
  paymentCount: 1,
  paymentAmountEgp: '10.00',
  feeEgp: '0.50',
  commissionEgp: '0.20',
  ...overrides,
});

const projection = (overrides: Partial<ProjectionRow> = {}): ProjectionRow => ({
  projectionId: randomUUID(),
  aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
  aggregateId: randomUUID(),
  eventId: randomUUID(),
  eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
  payload: payload(),
  occurredAt: new Date('2026-12-03T10:00:00.000Z'),
  asOf: new Date('2026-12-03T10:00:01.000Z'),
  ...overrides,
});

interface FindManyArgs {
  where: {
    aggregateType: string;
    eventType: string;
    occurredAt: { gte: Date; lt: Date };
    payload?: { path: string[]; equals: string };
  };
  select: Record<string, boolean>;
  distinct?: string[];
  orderBy: Array<Record<string, 'asc' | 'desc'>>;
}

/** Applies the same equality/range filters Prisma would send to Postgres. */
class FakeProjectionPrisma {
  rows: ProjectionRow[] = [];
  lastArgs?: FindManyArgs;

  readonly reconProjection = {
    findMany: async (args: FindManyArgs) => {
      this.lastArgs = args;
      const ordered = this.rows
        .filter(
          (row) =>
            row.aggregateType === args.where.aggregateType &&
            row.eventType === args.where.eventType &&
            row.occurredAt >= args.where.occurredAt.gte &&
            row.occurredAt < args.where.occurredAt.lt &&
            (!args.where.payload ||
              row.payload[args.where.payload.path[0]] === args.where.payload.equals),
        )
        .sort(
          (left, right) =>
            left.aggregateId.localeCompare(right.aggregateId) ||
            right.asOf.getTime() - left.asOf.getTime() ||
            right.projectionId.localeCompare(left.projectionId),
        );
      // Emulates PostgreSQL DISTINCT ON (aggregate_id).
      const seen = new Set<string>();
      const rows = args.distinct
        ? ordered.filter((row) => {
            if (seen.has(row.aggregateId)) return false;
            seen.add(row.aggregateId);
            return true;
          })
        : ordered;
      return rows.map((row) =>
        Object.fromEntries(
          Object.keys(args.select).map((field) => [field, row[field as keyof ProjectionRow]]),
        ),
      );
    },
  };
}

function build() {
  const prisma = new FakeProjectionPrisma();
  const repository = new PrismaPaymentAnalyticsRepository(prisma as unknown as PrismaService);
  return { prisma, repository };
}

const from = new Date('2026-12-03T00:00:00.000Z');
const to = new Date('2026-12-04T00:00:00.000Z');

describe('S7-ANALYTICS-01 - analytics projection contract', () => {
  it('reads a valid analytics aggregate', async () => {
    const h = build();
    h.prisma.rows = [projection()];

    const { rows, asOf, lagSeconds } = await h.repository.aggregateDaily(from, to);

    expect(rows).toHaveLength(1);
    expect(asOf).toEqual(new Date('2026-12-03T10:00:01.000Z'));
    expect(lagSeconds).toBe(1);
    expect(rows[0]).toMatchObject({ state: 'COMPLETED', paymentCount: 1 });
    expect(rows[0].paymentAmountEgp.amount).toBe('10.00');
    expect(h.prisma.lastArgs?.where.aggregateType).toBe(PAYMENT_ANALYTICS_AGGREGATE_TYPE);
    expect(h.prisma.lastArgs?.where.eventType).toBe(PAYMENT_ANALYTICS_EVENT_TYPE);
    expect(h.prisma.lastArgs?.select).not.toHaveProperty('eventType');
    expect(h.prisma.lastArgs?.distinct).toEqual(['aggregateId']);
    expect(h.prisma.lastArgs?.orderBy).toEqual([
      { aggregateId: 'asc' },
      { asOf: 'desc' },
      { projectionId: 'desc' },
    ]);
  });

  it('ignores an ordinary individual payment event', async () => {
    const h = build();
    h.prisma.rows = [
      projection({
        aggregateType: 'Payment',
        eventType: 'payment.completed',
        payload: {
          paymentRef: 'PL-1',
          state: 'COMPLETED',
          amountEgp: '10.00',
          feeEgp: '0.50',
        },
      }),
    ];

    await expect(h.repository.aggregateDaily(from, to)).resolves.toMatchObject({ rows: [] });
  });

  it('ignores an unsupported event type under the analytics aggregate', async () => {
    const h = build();
    h.prisma.rows = [projection({ eventType: 'payment.analytics.preview' })];

    await expect(h.repository.aggregateDaily(from, to)).resolves.toMatchObject({ rows: [] });
  });

  it('rejects a declared analytics record with missing fields and names the row', async () => {
    const h = build();
    const row = projection({ payload: payload({ paymentAmountEgp: undefined }) });
    h.prisma.rows = [row];

    await expect(h.repository.aggregateDaily(from, to)).rejects.toThrow(
      InternalServerErrorException,
    );
    await expect(h.repository.aggregateDaily(from, to)).rejects.toThrow(row.projectionId);
  });

  it('rejects an unknown state', async () => {
    const h = build();
    h.prisma.rows = [projection({ payload: payload({ state: 'SETTLED' }) })];

    await expect(h.repository.aggregateDaily(from, to)).rejects.toThrow(
      InternalServerErrorException,
    );
  });

  it('rejects malformed money instead of coercing it', async () => {
    const h = build();
    h.prisma.rows = [projection({ payload: payload({ feeEgp: '0.5' }) })];

    await expect(h.repository.aggregateDaily(from, to)).rejects.toThrow(
      InternalServerErrorException,
    );
  });

  it('keeps only the newest snapshot for one payment', async () => {
    const h = build();
    const aggregateId = randomUUID();
    const billerId = randomUUID();
    h.prisma.rows = [
      projection({
        aggregateId,
        payload: payload({ billerId, paymentCount: 1, paymentAmountEgp: '10.00' }),
        occurredAt: new Date('2026-12-03T11:00:00.000Z'),
        asOf: new Date('2026-12-03T11:00:01.000Z'),
      }),
      projection({
        aggregateId,
        payload: payload({ billerId, paymentCount: 1, paymentAmountEgp: '12.00' }),
        occurredAt: new Date('2026-12-03T10:00:00.000Z'),
        asOf: new Date('2026-12-03T12:00:01.000Z'),
      }),
    ];

    const { rows, asOf, lagSeconds } = await h.repository.aggregateDaily(from, to);

    expect(rows).toHaveLength(1);
    expect(rows[0].paymentCount).toBe(1);
    expect(rows[0].paymentAmountEgp.amount).toBe('12.00');
    // The counted snapshot and the watermark are the same row: newest asOf
    // wins even though its occurredAt is older.
    expect(asOf).toEqual(new Date('2026-12-03T12:00:01.000Z'));
    expect(lagSeconds).toBe(7201);
  });

  it('does not merge different billers', async () => {
    const h = build();
    h.prisma.rows = [
      projection({ payload: payload({ paymentAmountEgp: '10.00' }) }),
      projection({ payload: payload({ paymentAmountEgp: '20.00' }) }),
    ];

    const { rows } = await h.repository.aggregateDaily(from, to);

    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.paymentAmountEgp.amount).sort()).toEqual(['10.00', '20.00']);
  });

  it('applies the optional biller filter to the payload', async () => {
    const h = build();
    const billerId = randomUUID();
    h.prisma.rows = [
      projection({ payload: payload({ billerId }) }),
      projection({ payload: payload({ billerId: randomUUID() }) }),
    ];

    const { rows } = await h.repository.aggregateDaily(from, to, billerId);

    expect(rows).toHaveLength(1);
    expect(rows[0].billerId).toBe(billerId);
    expect(h.prisma.lastArgs?.where.payload).toEqual({
      path: ['billerId'],
      equals: billerId,
    });
  });

  it('normalizes an uppercase biller id before filtering the JSON payload', async () => {
    const h = build();
    const billerId = randomUUID();
    h.prisma.rows = [projection({ payload: payload({ billerId }) })];

    const { rows } = await h.repository.aggregateDaily(from, to, billerId.toUpperCase());

    expect(rows).toHaveLength(1);
    expect(h.prisma.lastArgs?.where.payload).toEqual({
      path: ['billerId'],
      equals: billerId,
    });
  });
});
