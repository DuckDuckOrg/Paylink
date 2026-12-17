import { randomUUID } from 'node:crypto';
import { PrismaPaymentProjectionRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/payment-projection.repository';
import {
  PAYMENT_SNAPSHOT_AGGREGATE_TYPE,
  PAYMENT_SNAPSHOT_EVENT_TYPE,
} from '../../apps/s7-reconciliation/src/reconciliation/domain/payment-projection';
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
  paymentRef: 'PL-1',
  state: 'COMPLETED',
  amountEgp: '10.00',
  feeEgp: '0.50',
  billerReference: 'B-1',
  ...overrides,
});

const projection = (overrides: Partial<ProjectionRow> = {}): ProjectionRow => ({
  projectionId: randomUUID(),
  aggregateType: PAYMENT_SNAPSHOT_AGGREGATE_TYPE,
  aggregateId: 'PL-1',
  eventId: randomUUID(),
  eventType: PAYMENT_SNAPSHOT_EVENT_TYPE,
  payload: payload(),
  occurredAt: new Date('2026-12-03T10:00:00.000Z'),
  asOf: new Date('2026-12-03T10:00:01.000Z'),
  ...overrides,
});

class FakeProjectionPrisma {
  rows: ProjectionRow[] = [];
  lastWhere?: {
    aggregateType: string;
    eventType: string;
    occurredAt?: { gte: Date; lt: Date };
    aggregateId?: string;
    payload?: { path: string[]; equals: string };
  };

  readonly reconProjection = {
    findMany: async (args: {
      where: FakeProjectionPrisma['lastWhere'];
      select: Record<string, boolean>;
    }) => {
      this.lastWhere = args.where;
      return this.matching()
        .sort(
          (left, right) =>
            left.asOf.getTime() - right.asOf.getTime() ||
            left.projectionId.localeCompare(right.projectionId),
        )
        .map((row) =>
          Object.fromEntries(
            Object.keys(args.select).map((field) => [field, row[field as keyof ProjectionRow]]),
          ),
        );
    },
    findFirst: async (args: {
      where: FakeProjectionPrisma['lastWhere'];
      select: Record<string, boolean>;
    }) => {
      this.lastWhere = args.where;
      const row = this.matching().sort(
        (left, right) =>
          right.asOf.getTime() - left.asOf.getTime() ||
          right.projectionId.localeCompare(left.projectionId),
      )[0];
      return row
        ? Object.fromEntries(
            Object.keys(args.select).map((field) => [field, row[field as keyof ProjectionRow]]),
          )
        : null;
    },
  };

  private matching(): ProjectionRow[] {
    const where = this.lastWhere;
    if (!where) return [];
    return this.rows.filter(
      (row) =>
        row.aggregateType === where.aggregateType &&
        row.eventType === where.eventType &&
        (!where.aggregateId || row.aggregateId === where.aggregateId) &&
        (!where.occurredAt ||
          (row.occurredAt >= where.occurredAt.gte && row.occurredAt < where.occurredAt.lt)) &&
        (!where.payload || row.payload[where.payload.path[0]] === where.payload.equals),
    );
  }
}

function build() {
  const prisma = new FakeProjectionPrisma();
  return {
    prisma,
    repository: new PrismaPaymentProjectionRepository(prisma as unknown as PrismaService),
  };
}

const from = new Date('2026-12-03T00:00:00.000Z');
const to = new Date('2026-12-04T00:00:00.000Z');

describe('S7 payment projection read port', () => {
  it('parses a valid payment snapshot', async () => {
    const h = build();
    h.prisma.rows = [projection()];

    const snapshots = await h.repository.findByDate(from, to);

    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({
      paymentRef: 'PL-1',
      state: 'COMPLETED',
      billerReference: 'B-1',
    });
    expect(snapshots[0].amountEgp.amount).toBe('10.00');
  });

  it('ignores ordinary payment events', async () => {
    const h = build();
    h.prisma.rows = [projection({ aggregateType: 'Payment', eventType: 'payment.completed' })];

    await expect(h.repository.findByDate(from, to)).resolves.toEqual([]);
  });

  it('keeps the newest written snapshot per payment', async () => {
    const h = build();
    h.prisma.rows = [
      projection({
        payload: payload({ amountEgp: '10.00' }),
        occurredAt: new Date('2026-12-03T11:00:00.000Z'),
        asOf: new Date('2026-12-03T11:00:01.000Z'),
      }),
      projection({
        payload: payload({ amountEgp: '12.00' }),
        occurredAt: new Date('2026-12-03T10:00:00.000Z'),
        asOf: new Date('2026-12-03T12:00:01.000Z'),
      }),
    ];

    const snapshots = await h.repository.findByDate(from, to);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].amountEgp.amount).toBe('12.00');
  });

  it('rejects an unknown state and malformed money', async () => {
    const unknown = build();
    unknown.prisma.rows = [projection({ payload: payload({ state: 'SETTLED' }) })];
    await expect(unknown.repository.findByDate(from, to)).rejects.toThrow(TypeError);

    const badMoney = build();
    badMoney.prisma.rows = [projection({ payload: payload({ feeEgp: '0.5' }) })];
    await expect(badMoney.repository.findByDate(from, to)).rejects.toThrow(TypeError);
  });

  it('normalizes an uppercase biller id', async () => {
    const h = build();
    const billerId = randomUUID();
    h.prisma.rows = [projection({ payload: payload({ billerId }) })];

    await h.repository.findByDate(from, to, billerId.toUpperCase());

    expect(h.prisma.lastWhere?.payload).toEqual({
      path: ['billerId'],
      equals: billerId,
    });
  });

  it('reads one payment by reference', async () => {
    const h = build();
    h.prisma.rows = [projection({ aggregateId: 'PL-9', payload: payload({ paymentRef: 'PL-9' }) })];

    await expect(h.repository.findByRef('PL-9')).resolves.toMatchObject({
      paymentRef: 'PL-9',
    });
    await expect(h.repository.findByRef('PL-404')).resolves.toBeNull();
  });
});
