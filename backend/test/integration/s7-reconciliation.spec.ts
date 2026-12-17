import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s7-reconciliation/src/database/prisma.service';
import { PrismaReconciliationRunRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-run.repository';
import { PrismaReconciliationDiscrepancyRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-discrepancy.repository';
import { PrismaPaymentAnalyticsRepository } from '../../apps/s7-reconciliation/src/admin-analytics/repositories/payment-analytics.repository';
import { ReconProjectionConsumer } from '../../apps/s7-reconciliation/src/admin-analytics/workers/recon-projection.consumer';
import { InMemoryMessageConsumer } from '../../apps/s7-reconciliation/src/messaging/in-memory-message-consumer.adapter';
import { cairoBusinessDayRange } from '../../apps/s7-reconciliation/src/common/business-day';
import {
  PAYMENT_ANALYTICS_AGGREGATE_TYPE,
  PAYMENT_ANALYTICS_EVENT_TYPE,
} from '../../apps/s7-reconciliation/src/admin-analytics/domain/payment-analytics-projection';
import {
  PAYMENT_SNAPSHOT_AGGREGATE_TYPE,
  PAYMENT_SNAPSHOT_EVENT_TYPE,
} from '../../apps/s7-reconciliation/src/reconciliation/domain/payment-projection';
import { PrismaSettlementRecordRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/settlement-record.repository';
import { PrismaSettlementLineRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/settlement-line.repository';
import { PrismaPaymentProjectionRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/payment-projection.repository';
import { ReconciliationEngine } from '../../apps/s7-reconciliation/src/reconciliation/reconciliation-engine.service';
import { DiscrepancyClassifier } from '../../apps/s7-reconciliation/src/reconciliation/discrepancy-classifier.service';
import { SettlementFileImporter } from '../../apps/s7-reconciliation/src/reconciliation/workers/settlement-file-importer.worker';
import { SettlementParserRegistry } from '../../apps/s7-reconciliation/src/reconciliation/settlement-parser-registry.service';
import { CanonicalCsvSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/canonical-csv-settlement-parser.adapter';
import { AquaCoSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/aqua-co-settlement-parser.adapter';
import { ElectroCoSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/electro-co-settlement-parser.adapter';
import { NetCoSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/net-co-settlement-parser.adapter';
import { TopUpNetSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/top-up-net-settlement-parser.adapter';

/**
 * S7 read-model evidence against a migrated Postgres.
 *   INTEGRATION_DATABASE_URL=postgresql://... npm run test:integration
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);

const config = {
  get: (key: string) => (key === 'databaseUrl' ? url : undefined),
} as unknown as ConfigService;

async function seedRun(
  prisma: PrismaService,
  overrides: {
    billerId: string;
    runNo: number;
    status?: 'RUNNING' | 'COMPLETED' | 'FAILED';
    startedAt?: Date;
  },
) {
  const businessDate = new Date('2026-12-03T00:00:00.000Z');
  const settlement = await prisma.settlementRecord.create({
    data: {
      billerId: overrides.billerId,
      fileName: `netco-${overrides.runNo}.csv`,
      businessDate,
      checksum: 'a'.repeat(64),
      totalEgp: '184230.50',
      status: 'PROCESSED',
    },
  });
  const run = await prisma.reconciliationRun.create({
    data: {
      runNo: overrides.runNo,
      billerId: overrides.billerId,
      businessDate,
      status: overrides.status ?? 'COMPLETED',
      startedAt: overrides.startedAt ?? new Date('2026-12-04T02:00:00.000Z'),
      completedAt: new Date('2026-12-04T02:10:00.000Z'),
      settlementRecord: {
        connect: { settlementRecordId: settlement.settlementRecordId },
      },
    },
  });
  return run;
}

describeDb('S7 reconciliation reads on Postgres', () => {
  it('S7-RECON-01 - filters, counts and pages runs with a stable keyset cursor', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaReconciliationRunRepository(prisma);
    const billerId = randomUUID();
    const startedAt = new Date('2026-12-04T02:00:00.000Z');
    const runIds: string[] = [];

    try {
      for (let index = 0; index < 3; index += 1) {
        const run = await seedRun(prisma, { billerId, runNo: index + 1, startedAt });
        runIds.push(run.runId);
      }

      const filter = {
        businessDate: new Date('2026-12-03T00:00:00.000Z'),
        billerId,
        status: 'COMPLETED' as const,
      };
      await expect(repository.count(filter)).resolves.toBe(3);

      const first = await repository.search({ ...filter, limit: 2 });
      expect(first.items).toHaveLength(2);
      expect(first.items[0].settlementTotalEgp.toFixed(2)).toBe('184230.50');
      expect(first.items[0].run.startedAt).toEqual(startedAt);
      expect(first.nextCursor).not.toBeNull();

      const second = await repository.search({
        ...filter,
        limit: 2,
        cursor: first.nextCursor ?? undefined,
      });
      expect(second.items).toHaveLength(1);
      expect(second.nextCursor).toBeNull();

      const seen = [...first.items, ...second.items].map((item) => item.run.runId);
      expect(new Set(seen).size).toBe(3);
      expect(seen).toEqual([...runIds].sort().reverse());

      await expect(repository.count({ billerId: randomUUID() })).resolves.toBe(0);
    } finally {
      await prisma.reconciliationRun.deleteMany({ where: { billerId } });
      await prisma.settlementRecord.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S7-RECON-01 - businessDate filtering is independent of the database session timezone', async () => {
    const scopedUrl = new URL(url ?? 'postgresql://localhost/paylink');
    scopedUrl.searchParams.set('connection_limit', '1');
    const prisma = new PrismaService({
      get: () => scopedUrl.toString(),
    } as unknown as ConfigService);
    const repository = new PrismaReconciliationRunRepository(prisma);
    const billerId = randomUUID();

    try {
      const run = await seedRun(prisma, { billerId, runNo: 1 });
      await prisma.$executeRawUnsafe("SET TIME ZONE 'Africa/Cairo'");
      const [{ TimeZone }] =
        await prisma.$queryRawUnsafe<Array<{ TimeZone: string }>>('SHOW TIME ZONE');
      expect(TimeZone).toBe('Africa/Cairo');

      const page = await repository.search({
        businessDate: new Date('2026-12-03T00:00:00.000Z'),
        billerId,
        limit: 5,
      });
      expect(page.items.map((item) => item.run.runId)).toEqual([run.runId]);
    } finally {
      await prisma.reconciliationRun.deleteMany({ where: { billerId } });
      await prisma.settlementRecord.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S7-RECON-02 - detail loads the settlement and every discrepancy in order', async () => {
    const prisma = new PrismaService(config);
    const runs = new PrismaReconciliationRunRepository(prisma);
    const discrepancies = new PrismaReconciliationDiscrepancyRepository(prisma);
    const billerId = randomUUID();

    try {
      const run = await seedRun(prisma, { billerId, runNo: 1 });
      const later = await prisma.reconciliationDiscrepancy.create({
        data: {
          run: { connect: { runId: run.runId } },
          billerId,
          paymentRef: 'PL-2',
          discrepancyType: 'MISSING',
          status: 'RESOLVED',
          detectedAt: new Date('2026-12-04T03:00:00.000Z'),
        },
      });
      const earlier = await prisma.reconciliationDiscrepancy.create({
        data: {
          run: { connect: { runId: run.runId } },
          billerId,
          paymentRef: 'PL-1',
          discrepancyType: 'STALE_SUCCESS',
          status: 'OPEN',
          detectedAt: new Date('2026-12-04T02:00:00.000Z'),
        },
      });

      const detail = await runs.findById(run.runId);
      expect(detail?.settlementRecord.totalEgp.toFixed(2)).toBe('184230.50');

      const all = await discrepancies.findByRun(run.runId);
      expect(all.map((row) => row.discrepancyId)).toEqual([
        earlier.discrepancyId,
        later.discrepancyId,
      ]);

      const open = await discrepancies.findByRun(run.runId, 'OPEN');
      expect(open.map((row) => row.discrepancyId)).toEqual([earlier.discrepancyId]);

      await expect(runs.findById('99999999-9999-4999-8999-999999999999')).resolves.toBeNull();
    } finally {
      await prisma.reconciliationDiscrepancy.deleteMany({ where: { billerId } });
      await prisma.reconciliationRun.deleteMany({ where: { billerId } });
      await prisma.settlementRecord.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S7-RECON-03 - discrepancy filters, count and cursor agree', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaReconciliationDiscrepancyRepository(prisma);
    const billerId = randomUUID();

    try {
      const run = await seedRun(prisma, { billerId, runNo: 1 });
      const base = new Date('2026-12-04T02:00:00.000Z');
      for (let index = 0; index < 3; index += 1) {
        await prisma.reconciliationDiscrepancy.create({
          data: {
            run: { connect: { runId: run.runId } },
            billerId,
            paymentRef: `PL-${index}`,
            discrepancyType: index === 0 ? 'AMOUNT_MISMATCH' : 'MISSING',
            status: index === 0 ? 'RESOLVED' : 'OPEN',
            detectedAt: new Date(base.getTime() + index * 60_000),
          },
        });
      }

      await expect(repository.count({ runId: run.runId })).resolves.toBe(3);
      await expect(repository.count({ runId: run.runId, status: 'OPEN' })).resolves.toBe(2);
      await expect(
        repository.count({
          runId: run.runId,
          discrepancyType: 'AMOUNT_MISMATCH',
        }),
      ).resolves.toBe(1);
      await expect(repository.count({ runId: run.runId, paymentRef: 'PL-1' })).resolves.toBe(1);

      const first = await repository.search({ runId: run.runId, limit: 2 });
      expect(first.items.map((row) => row.paymentRef)).toEqual(['PL-2', 'PL-1']);
      const second = await repository.search({
        runId: run.runId,
        limit: 2,
        cursor: first.nextCursor ?? undefined,
      });
      expect(second.items.map((row) => row.paymentRef)).toEqual(['PL-0']);
      expect(second.nextCursor).toBeNull();
    } finally {
      await prisma.reconciliationDiscrepancy.deleteMany({ where: { billerId } });
      await prisma.reconciliationRun.deleteMany({ where: { billerId } });
      await prisma.settlementRecord.deleteMany({ where: { billerId } });
      await prisma.$disconnect();
    }
  });

  it('S7-ANALYTICS-01 - aggregates only projection rows inside the Cairo day', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaPaymentAnalyticsRepository(prisma);
    const billerId = randomUUID();
    const otherBillerId = randomUUID();
    const eventIds: string[] = [];
    const { from, to } = cairoBusinessDayRange('2026-01-15');

    const append = async (occurredAt: Date, payload: Record<string, unknown>): Promise<void> => {
      const eventId = randomUUID();
      eventIds.push(eventId);
      await prisma.reconProjection.create({
        data: {
          aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
          aggregateId: eventId,
          eventId,
          eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
          payload: payload as Prisma.InputJsonValue,
          occurredAt,
          asOf: new Date(),
        },
      });
    };

    try {
      await append(new Date(from.getTime() - 1), {
        billerId,
        state: 'COMPLETED',
        paymentCount: 1,
        paymentAmountEgp: '1.00',
        feeEgp: '0.10',
        commissionEgp: '0.05',
      });
      await append(from, {
        billerId,
        state: 'COMPLETED',
        paymentCount: 2,
        paymentAmountEgp: '20.00',
        feeEgp: '2.00',
        commissionEgp: '1.00',
      });
      await append(new Date(to.getTime() - 1), {
        billerId,
        state: 'COMPLETED',
        paymentCount: 3,
        paymentAmountEgp: '30.00',
        feeEgp: '3.00',
        commissionEgp: '1.50',
      });
      await append(to, {
        billerId,
        state: 'COMPLETED',
        paymentCount: 4,
        paymentAmountEgp: '40.00',
        feeEgp: '4.00',
        commissionEgp: '2.00',
      });
      await append(from, {
        billerId: otherBillerId,
        state: 'FAILED',
        paymentCount: 5,
        paymentAmountEgp: '50.00',
        feeEgp: '0.00',
        commissionEgp: '0.00',
      });

      const { rows, asOf, lagSeconds } = await repository.aggregateDaily(from, to);
      expect(rows).toHaveLength(2);
      expect(asOf).toBeInstanceOf(Date);
      expect(lagSeconds).toBeGreaterThanOrEqual(0);
      const completed = rows.find((row) => row.billerId === billerId && row.state === 'COMPLETED');
      expect(completed?.paymentCount).toBe(5);
      expect(completed?.paymentAmountEgp.amount).toBe('50.00');
      expect(completed?.feeEgp.amount).toBe('5.00');
      expect(completed?.commissionEgp.amount).toBe('2.50');

      const { rows: filtered } = await repository.aggregateDaily(from, to, otherBillerId);
      expect(filtered).toHaveLength(1);
      expect(filtered[0].state).toBe('FAILED');
      expect(filtered[0].paymentCount).toBe(5);
    } finally {
      await prisma.reconProjection.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.$disconnect();
    }
  });

  it('S7-ANALYTICS-01 - a consumed analytics event reaches the query once', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaPaymentAnalyticsRepository(prisma);
    const worker = new ReconProjectionConsumer(new InMemoryMessageConsumer(), repository, config);
    const billerId = randomUUID();
    const aggregateId = randomUUID();
    const eventId = randomUUID();
    const { from, to } = cairoBusinessDayRange('2026-01-15');

    try {
      await worker.handle({
        topic: 'paylink.payments',
        key: aggregateId,
        value: {
          billerId,
          state: 'COMPLETED',
          paymentCount: 1,
          paymentAmountEgp: '10.00',
          feeEgp: '0.10',
          commissionEgp: '0.05',
        } as Prisma.InputJsonValue,
        headers: {
          eventId,
          eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
          aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
          aggregateId,
          occurredAt: '2026-01-15T10:00:00.000Z',
        },
      });

      const { rows } = await repository.aggregateDaily(from, to, billerId);
      expect(rows).toHaveLength(1);
      expect(rows[0].paymentAmountEgp.amount).toBe('10.00');
    } finally {
      await prisma.reconProjection.deleteMany({ where: { eventId } });
      await prisma.processedEvent.deleteMany({ where: { eventId, consumer: 's7-reconciliation' } });
      await prisma.$disconnect();
    }
  });

  it('S7-ANALYTICS-01 - the newest written snapshot wins at Postgres level', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaPaymentAnalyticsRepository(prisma);
    const billerId = randomUUID();
    const aggregateId = randomUUID();
    const eventIds = [randomUUID(), randomUUID()];
    const { from, to } = cairoBusinessDayRange('2026-01-15');

    try {
      await prisma.reconProjection.createMany({
        data: [
          {
            aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
            aggregateId,
            eventId: eventIds[0],
            eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
            payload: {
              billerId,
              state: 'COMPLETED',
              paymentCount: 1,
              paymentAmountEgp: '10.00',
              feeEgp: '0.00',
              commissionEgp: '0.00',
            },
            occurredAt: new Date('2026-01-15T11:00:00.000Z'),
            asOf: new Date('2026-01-15T11:00:01.000Z'),
          },
          {
            aggregateType: PAYMENT_ANALYTICS_AGGREGATE_TYPE,
            aggregateId,
            eventId: eventIds[1],
            eventType: PAYMENT_ANALYTICS_EVENT_TYPE,
            payload: {
              billerId,
              state: 'COMPLETED',
              paymentCount: 1,
              paymentAmountEgp: '12.00',
              feeEgp: '0.00',
              commissionEgp: '0.00',
            },
            occurredAt: new Date('2026-01-15T10:00:00.000Z'),
            asOf: new Date('2026-01-15T12:00:01.000Z'),
          },
        ],
      });

      const { rows, asOf } = await repository.aggregateDaily(from, to, billerId);
      expect(rows).toHaveLength(1);
      expect(rows[0].paymentAmountEgp.amount).toBe('12.00');
      expect(asOf).toEqual(new Date('2026-01-15T12:00:01.000Z'));
    } finally {
      await prisma.reconProjection.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.$disconnect();
    }
  });

  it('S7-RECON-02 - imports, reconciles and stays idempotent', async () => {
    const prisma = new PrismaService(config);
    const records = new PrismaSettlementRecordRepository(prisma);
    const lines = new PrismaSettlementLineRepository(prisma);
    const runs = new PrismaReconciliationRunRepository(prisma);
    const discrepancies = new PrismaReconciliationDiscrepancyRepository(prisma);
    const payments = new PrismaPaymentProjectionRepository(prisma);
    const importer = new SettlementFileImporter(
      records,
      lines,
      new SettlementParserRegistry(
        new CanonicalCsvSettlementParser(),
        new AquaCoSettlementParser(),
        new ElectroCoSettlementParser(),
        new NetCoSettlementParser(),
        new TopUpNetSettlementParser(),
      ),
    );
    const engine = new ReconciliationEngine(
      records,
      lines,
      runs,
      discrepancies,
      payments,
      new DiscrepancyClassifier(),
    );
    const billerId = randomUUID();
    const businessDate = new Date('2026-12-13T00:00:00.000Z');
    const fileName = `canonical-${randomUUID()}.csv`;
    const eventIds = [randomUUID(), randomUUID()];
    const content =
      'payment_ref,amount_egp,status,biller_reference,outcome\nPL-1,10.00,OK,,SUCCESS\nPL-2,5.00,OK,,SUCCESS\n';
    const file = {
      fileName,
      billerId,
      billerCode: 'CANONICAL',
      businessDate,
      content,
    };
    let settlementRecordId: string | undefined;
    let runId: string | undefined;

    try {
      await prisma.reconProjection.createMany({
        data: [
          {
            aggregateType: PAYMENT_SNAPSHOT_AGGREGATE_TYPE,
            aggregateId: 'PL-1',
            eventId: eventIds[0],
            eventType: PAYMENT_SNAPSHOT_EVENT_TYPE,
            payload: {
              billerId,
              paymentRef: 'PL-1',
              state: 'COMPLETED',
              amountEgp: '10.00',
              feeEgp: '0.50',
              billerReference: null,
            },
            occurredAt: new Date('2026-12-13T10:00:00.000Z'),
            asOf: new Date('2026-12-13T10:00:01.000Z'),
          },
          {
            aggregateType: PAYMENT_SNAPSHOT_AGGREGATE_TYPE,
            aggregateId: 'PL-2',
            eventId: eventIds[1],
            eventType: PAYMENT_SNAPSHOT_EVENT_TYPE,
            payload: {
              billerId,
              paymentRef: 'PL-2',
              state: 'COMPLETED',
              amountEgp: '4.00',
              feeEgp: '0.20',
              billerReference: null,
            },
            occurredAt: new Date('2026-12-13T11:00:00.000Z'),
            asOf: new Date('2026-12-13T11:00:01.000Z'),
          },
        ],
      });

      const imported = await importer.importFile(file);
      settlementRecordId = imported.record.settlementRecordId;
      expect(imported.record.status).toBe('PROCESSED');
      expect(await lines.countByRecord(settlementRecordId)).toBe(2);

      const run = await engine.reconcile(businessDate, billerId);
      runId = run.runId;
      expect(run.status).toBe('COMPLETED');
      const audits = await prisma.auditRecord.findMany({
        where: { entityId: run.runId },
        orderBy: { occurredAt: 'asc' },
      });
      expect(audits.map((audit) => audit.action)).toEqual([
        'RECONCILIATION_RUN_STARTED',
        'RECONCILIATION_RUN_COMPLETED',
      ]);
      expect(audits[0]).toMatchObject({
        actorType: 'SYSTEM',
        entityType: 'ReconciliationRun',
      });
      expect(audits[0].retentionUntil.getUTCFullYear()).toBe(
        audits[0].occurredAt.getUTCFullYear() + 7,
      );
      const found = await prisma.reconciliationDiscrepancy.findMany({
        where: { runId: run.runId },
      });
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({
        paymentRef: 'PL-2',
        discrepancyType: 'AMOUNT_MISMATCH',
        status: 'OPEN',
      });

      const again = await engine.reconcile(businessDate, billerId);
      expect(again.runId).toBe(run.runId);
      expect(await prisma.reconciliationRun.count({ where: { billerId } })).toBe(1);
      expect(await prisma.auditRecord.count({ where: { entityId: run.runId } })).toBe(2);

      const reimported = await importer.importFile(file);
      expect(reimported.created).toBe(false);
      expect(await lines.countByRecord(settlementRecordId)).toBe(2);
    } finally {
      if (settlementRecordId) {
        await prisma.settlementLine.deleteMany({ where: { settlementRecordId } });
      }
      if (runId) {
        await prisma.auditRecord.deleteMany({ where: { entityId: runId } });
      }
      await prisma.reconciliationDiscrepancy.deleteMany({ where: { billerId } });
      await prisma.reconciliationRun.deleteMany({ where: { billerId } });
      await prisma.settlementRecord.deleteMany({ where: { billerId } });
      await prisma.reconProjection.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.$disconnect();
    }
  });
});
