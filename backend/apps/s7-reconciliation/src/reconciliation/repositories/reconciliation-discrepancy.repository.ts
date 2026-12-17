import { Injectable } from '@nestjs/common';
import type {
  DiscrepancyStatus,
  DiscrepancyType,
  ReconciliationDiscrepancy,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Fields the reconciliation report and discrepancy list expose. */
export type ReconciliationDiscrepancyView = Pick<
  ReconciliationDiscrepancy,
  | 'discrepancyId'
  | 'runId'
  | 'paymentRef'
  | 'discrepancyType'
  | 'status'
  | 'detectedAt'
  | 'resolvedByStaffId'
  | 'resolutionNotes'
>;

const VIEW_SELECT = {
  discrepancyId: true,
  runId: true,
  paymentRef: true,
  discrepancyType: true,
  status: true,
  detectedAt: true,
  resolvedByStaffId: true,
  resolutionNotes: true,
} as const;

export interface ReconciliationDiscrepancyFilter {
  runId?: string;
  status?: DiscrepancyStatus;
  discrepancyType?: DiscrepancyType;
  paymentRef?: string;
}

export interface ReconciliationDiscrepancyCursor {
  detectedAt: Date;
  discrepancyId: string;
}

export interface ReconciliationDiscrepancyQuery extends ReconciliationDiscrepancyFilter {
  limit: number;
  cursor?: ReconciliationDiscrepancyCursor;
}

export interface ReconciliationDiscrepancyPage {
  items: ReconciliationDiscrepancyView[];
  nextCursor: ReconciliationDiscrepancyCursor | null;
}

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class ReconciliationDiscrepancyRepository {
  abstract save(discrepancy: ReconciliationDiscrepancy): Promise<ReconciliationDiscrepancy>;
  abstract findByRun(
    runId: string,
    status?: DiscrepancyStatus,
  ): Promise<ReconciliationDiscrepancyView[]>;
  abstract findById(id: string): Promise<ReconciliationDiscrepancy | null>;
  abstract findMany(
    args?: Prisma.ReconciliationDiscrepancyFindManyArgs,
  ): Promise<ReconciliationDiscrepancy[]>;
  abstract search(query: ReconciliationDiscrepancyQuery): Promise<ReconciliationDiscrepancyPage>;
  abstract count(filter: ReconciliationDiscrepancyFilter): Promise<number>;
  abstract create(
    data: Prisma.ReconciliationDiscrepancyCreateInput,
  ): Promise<ReconciliationDiscrepancy>;
  abstract createMany(data: Prisma.ReconciliationDiscrepancyCreateManyInput[]): Promise<number>;
}

@Injectable()
export class PrismaReconciliationDiscrepancyRepository extends ReconciliationDiscrepancyRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(discrepancy: ReconciliationDiscrepancy): Promise<ReconciliationDiscrepancy> {
    // detectedAt is a keyset ordering key; an update must never move a row
    // between pages of an in-flight cursor.
    const { discrepancyId, detectedAt: _detectedAt, ...data } = discrepancy;
    return this.prisma.reconciliationDiscrepancy.upsert({
      where: { discrepancyId },
      update: data,
      create: discrepancy,
    });
  }

  findByRun(runId: string, status?: DiscrepancyStatus): Promise<ReconciliationDiscrepancyView[]> {
    return this.prisma.reconciliationDiscrepancy.findMany({
      where: { runId, ...(status ? { status } : {}) },
      select: VIEW_SELECT,
      orderBy: [{ detectedAt: 'asc' }, { discrepancyId: 'asc' }],
    });
  }

  findById(id: string): Promise<ReconciliationDiscrepancy | null> {
    return this.prisma.reconciliationDiscrepancy.findUnique({ where: { discrepancyId: id } });
  }

  findMany(
    args?: Prisma.ReconciliationDiscrepancyFindManyArgs,
  ): Promise<ReconciliationDiscrepancy[]> {
    return this.prisma.reconciliationDiscrepancy.findMany(args);
  }

  async search(query: ReconciliationDiscrepancyQuery): Promise<ReconciliationDiscrepancyPage> {
    const where = this.where(query);
    const rows = await this.prisma.reconciliationDiscrepancy.findMany({
      where: query.cursor
        ? {
            AND: [
              where,
              {
                OR: [
                  { detectedAt: { lt: query.cursor.detectedAt } },
                  {
                    detectedAt: query.cursor.detectedAt,
                    discrepancyId: { lt: query.cursor.discrepancyId },
                  },
                ],
              },
            ],
          }
        : where,
      select: VIEW_SELECT,
      orderBy: [{ detectedAt: 'desc' }, { discrepancyId: 'desc' }],
      take: query.limit + 1,
    });

    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      items: page,
      nextCursor:
        rows.length > query.limit && last
          ? { detectedAt: last.detectedAt, discrepancyId: last.discrepancyId }
          : null,
    };
  }

  count(filter: ReconciliationDiscrepancyFilter): Promise<number> {
    return this.prisma.reconciliationDiscrepancy.count({ where: this.where(filter) });
  }

  create(data: Prisma.ReconciliationDiscrepancyCreateInput): Promise<ReconciliationDiscrepancy> {
    return this.prisma.reconciliationDiscrepancy.create({ data });
  }

  async createMany(data: Prisma.ReconciliationDiscrepancyCreateManyInput[]): Promise<number> {
    if (data.length === 0) {
      return 0;
    }
    const result = await this.prisma.reconciliationDiscrepancy.createMany({
      data,
      skipDuplicates: true,
    });
    return result.count;
  }

  private where(
    filter: ReconciliationDiscrepancyFilter,
  ): Prisma.ReconciliationDiscrepancyWhereInput {
    return {
      ...(filter.runId ? { runId: filter.runId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.discrepancyType ? { discrepancyType: filter.discrepancyType } : {}),
      ...(filter.paymentRef ? { paymentRef: filter.paymentRef } : {}),
    };
  }
}
