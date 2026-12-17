import { Injectable } from '@nestjs/common';
import type { ReconciliationRun, ReconciliationRunStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export type ReconciliationRunWithSettlement = Prisma.ReconciliationRunGetPayload<{
  include: {
    settlementRecord: {
      select: {
        fileName: true;
        totalEgp: true;
        importedAt: true;
        status: true;
      };
    };
  };
}>;

export interface ReconciliationRunFilter {
  businessDate?: Date;
  billerId?: string;
  status?: ReconciliationRunStatus;
}

export interface ReconciliationRunCursor {
  startedAt: Date;
  runId: string;
}

export interface ReconciliationRunQuery extends ReconciliationRunFilter {
  limit: number;
  cursor?: ReconciliationRunCursor;
}

export interface ReconciliationRunSummary {
  run: ReconciliationRun;
  settlementTotalEgp: Prisma.Decimal;
  discrepancyCount: number;
}

export interface ReconciliationRunPage {
  items: ReconciliationRunSummary[];
  nextCursor: ReconciliationRunCursor | null;
}

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class ReconciliationRunRepository {
  abstract save(run: ReconciliationRun): Promise<ReconciliationRun>;
  abstract findById(id: string): Promise<ReconciliationRunWithSettlement | null>;
  abstract findByDate(date: Date, billerId: string): Promise<ReconciliationRun[]>;
  abstract findBySettlementRecord(settlementRecordId: string): Promise<ReconciliationRun | null>;
  abstract findMany(args?: Prisma.ReconciliationRunFindManyArgs): Promise<ReconciliationRun[]>;
  abstract search(query: ReconciliationRunQuery): Promise<ReconciliationRunPage>;
  abstract count(filter: ReconciliationRunFilter): Promise<number>;
  abstract create(data: Prisma.ReconciliationRunCreateInput): Promise<ReconciliationRun>;
}

@Injectable()
export class PrismaReconciliationRunRepository extends ReconciliationRunRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(run: ReconciliationRun): Promise<ReconciliationRun> {
    // startedAt is a keyset ordering key; an update must never move a row
    // between pages of an in-flight cursor. A run returned by findById also
    // carries its settlement relation, which is not writable here.
    const {
      runId,
      startedAt,
      settlementRecord: _settlementRecord,
      ...data
    } = run as ReconciliationRun & { settlementRecord?: unknown };
    return this.prisma.reconciliationRun.upsert({
      where: { runId },
      update: data,
      create: { ...data, runId, startedAt },
    });
  }

  findById(id: string): Promise<ReconciliationRunWithSettlement | null> {
    return this.prisma.reconciliationRun.findUnique({
      where: { runId: id },
      include: {
        settlementRecord: {
          select: { fileName: true, totalEgp: true, importedAt: true, status: true },
        },
      },
    });
  }

  findByDate(date: Date, billerId: string): Promise<ReconciliationRun[]> {
    return this.prisma.reconciliationRun.findMany({
      where: { businessDate: date, billerId },
      orderBy: { runNo: 'desc' },
    });
  }

  findBySettlementRecord(settlementRecordId: string): Promise<ReconciliationRun | null> {
    return this.prisma.reconciliationRun.findUnique({ where: { settlementRecordId } });
  }

  findMany(args?: Prisma.ReconciliationRunFindManyArgs): Promise<ReconciliationRun[]> {
    return this.prisma.reconciliationRun.findMany(args);
  }

  async search(query: ReconciliationRunQuery): Promise<ReconciliationRunPage> {
    const where = this.where(query);
    const rows = await this.prisma.reconciliationRun.findMany({
      where: query.cursor
        ? {
            AND: [
              where,
              {
                OR: [
                  { startedAt: { lt: query.cursor.startedAt } },
                  {
                    startedAt: query.cursor.startedAt,
                    runId: { lt: query.cursor.runId },
                  },
                ],
              },
            ],
          }
        : where,
      include: {
        settlementRecord: { select: { totalEgp: true } },
        _count: { select: { discrepancies: true } },
      },
      orderBy: [{ startedAt: 'desc' }, { runId: 'desc' }],
      take: query.limit + 1,
    });

    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        run: row,
        settlementTotalEgp: row.settlementRecord.totalEgp,
        discrepancyCount: row._count.discrepancies,
      })),
      nextCursor:
        rows.length > query.limit && last ? { startedAt: last.startedAt, runId: last.runId } : null,
    };
  }

  count(filter: ReconciliationRunFilter): Promise<number> {
    return this.prisma.reconciliationRun.count({ where: this.where(filter) });
  }

  create(data: Prisma.ReconciliationRunCreateInput): Promise<ReconciliationRun> {
    return this.prisma.reconciliationRun.create({ data });
  }

  private where(filter: ReconciliationRunFilter): Prisma.ReconciliationRunWhereInput {
    return {
      ...(filter.businessDate ? { businessDate: filter.businessDate } : {}),
      ...(filter.billerId ? { billerId: filter.billerId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    };
  }
}
