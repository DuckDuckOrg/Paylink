import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { PrismaReconciliationRunRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-run.repository';
import { PrismaReconciliationDiscrepancyRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-discrepancy.repository';
import type { PrismaService } from '../../apps/s7-reconciliation/src/database/prisma.service';
import { makeDiscrepancy, makeRun, makeSettlement } from '../harness/s7-fakes';

function runPrisma() {
  return {
    reconciliationRun: {
      upsert: jest.fn(async (args: unknown) => args),
      findUnique: jest.fn(async () => null),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
    },
  };
}

function discrepancyPrisma() {
  return {
    reconciliationDiscrepancy: {
      upsert: jest.fn(async (args: unknown) => args),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
    },
  };
}

describe('S7 repository persistence rules', () => {
  it('never updates the run keyset ordering key, but creates it', async () => {
    const prisma = runPrisma();
    const repository = new PrismaReconciliationRunRepository(prisma as unknown as PrismaService);
    const run = makeRun({ startedAt: new Date('2026-12-04T02:00:00.000Z') });
    const enriched = { ...run, settlementRecord: makeSettlement() };

    await repository.save(enriched);

    const args = prisma.reconciliationRun.upsert.mock.calls[0][0] as {
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    };
    expect(args.update).not.toHaveProperty('startedAt');
    expect(args.update).not.toHaveProperty('settlementRecord');
    expect(args.update).toMatchObject({ status: run.status, runNo: run.runNo });
    expect(args.create.startedAt).toEqual(run.startedAt);
    expect(args.create).not.toHaveProperty('settlementRecord');
  });

  it('never updates the discrepancy keyset ordering key, but creates it', async () => {
    const prisma = discrepancyPrisma();
    const repository = new PrismaReconciliationDiscrepancyRepository(
      prisma as unknown as PrismaService,
    );
    const discrepancy = makeDiscrepancy({
      detectedAt: new Date('2026-12-04T02:00:00.000Z'),
    });

    await repository.save(discrepancy);

    const args = prisma.reconciliationDiscrepancy.upsert.mock.calls[0][0] as {
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    };
    expect(args.update).not.toHaveProperty('detectedAt');
    expect(args.update).toMatchObject({ status: discrepancy.status });
    expect(args.create.detectedAt).toEqual(discrepancy.detectedAt);
  });

  it('pages runs by the composite key with one extra row', async () => {
    const prisma = runPrisma();
    const repository = new PrismaReconciliationRunRepository(prisma as unknown as PrismaService);
    const cursor = {
      startedAt: new Date('2026-12-04T02:00:00.000Z'),
      runId: randomUUID(),
    };

    await repository.search({ billerId: randomUUID(), limit: 2, cursor });

    const args = prisma.reconciliationRun.findMany.mock.calls[0][0] as {
      take: number;
      orderBy: unknown;
      where: { AND: unknown[] };
    };
    expect(args.take).toBe(3);
    expect(args.orderBy).toEqual([{ startedAt: 'desc' }, { runId: 'desc' }]);
    expect(args.where.AND[1]).toEqual({
      OR: [
        { startedAt: { lt: cursor.startedAt } },
        { startedAt: cursor.startedAt, runId: { lt: cursor.runId } },
      ],
    });
  });

  it('counts runs with the same filters as the page', async () => {
    const prisma = runPrisma();
    const repository = new PrismaReconciliationRunRepository(prisma as unknown as PrismaService);
    const filter = {
      businessDate: new Date('2026-12-03T00:00:00.000Z'),
      billerId: randomUUID(),
      status: 'COMPLETED' as const,
    };

    await repository.count(filter);

    expect(prisma.reconciliationRun.count).toHaveBeenCalledWith({ where: filter });
  });

  it('selects only the settlement summary fields the report exposes', async () => {
    const prisma = runPrisma();
    const repository = new PrismaReconciliationRunRepository(prisma as unknown as PrismaService);

    await repository.findById(randomUUID());

    expect(prisma.reconciliationRun.findUnique).toHaveBeenCalledWith({
      where: { runId: expect.any(String) },
      include: {
        settlementRecord: {
          select: { fileName: true, totalEgp: true, importedAt: true, status: true },
        },
      },
    });
  });

  it('pages discrepancies by the composite key and narrows the view', async () => {
    const prisma = discrepancyPrisma();
    const repository = new PrismaReconciliationDiscrepancyRepository(
      prisma as unknown as PrismaService,
    );
    const cursor = {
      detectedAt: new Date('2026-12-04T02:00:00.000Z'),
      discrepancyId: randomUUID(),
    };

    await repository.search({ status: 'OPEN', limit: 2, cursor });

    const args = prisma.reconciliationDiscrepancy.findMany.mock.calls[0][0] as {
      take: number;
      orderBy: unknown;
      select: Record<string, boolean>;
      where: { AND: unknown[] };
    };
    expect(args.take).toBe(3);
    expect(args.orderBy).toEqual([{ detectedAt: 'desc' }, { discrepancyId: 'desc' }]);
    expect(args.where.AND[1]).toEqual({
      OR: [
        { detectedAt: { lt: cursor.detectedAt } },
        { detectedAt: cursor.detectedAt, discrepancyId: { lt: cursor.discrepancyId } },
      ],
    });
    expect(args.select).not.toHaveProperty('billerId');
    expect(args.select).not.toHaveProperty('settlementRecordId');
  });
});
