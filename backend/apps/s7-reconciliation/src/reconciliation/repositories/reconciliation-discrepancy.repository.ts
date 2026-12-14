import { Injectable } from '@nestjs/common';
import type { DiscrepancyStatus, ReconciliationDiscrepancy, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class ReconciliationDiscrepancyRepository {
  abstract save(discrepancy: ReconciliationDiscrepancy): Promise<ReconciliationDiscrepancy>;
  abstract findByRun(
    runId: string,
    status: DiscrepancyStatus,
  ): Promise<ReconciliationDiscrepancy[]>;
  abstract findById(id: string): Promise<ReconciliationDiscrepancy | null>;
  abstract findMany(
    args?: Prisma.ReconciliationDiscrepancyFindManyArgs,
  ): Promise<ReconciliationDiscrepancy[]>;
  abstract create(
    data: Prisma.ReconciliationDiscrepancyCreateInput,
  ): Promise<ReconciliationDiscrepancy>;
}

@Injectable()
export class PrismaReconciliationDiscrepancyRepository extends ReconciliationDiscrepancyRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(discrepancy: ReconciliationDiscrepancy): Promise<ReconciliationDiscrepancy> {
    const { discrepancyId, ...data } = discrepancy;
    return this.prisma.reconciliationDiscrepancy.upsert({
      where: { discrepancyId },
      update: data,
      create: discrepancy,
    });
  }

  findByRun(runId: string, status: DiscrepancyStatus): Promise<ReconciliationDiscrepancy[]> {
    return this.prisma.reconciliationDiscrepancy.findMany({
      where: { runId, status },
      orderBy: { detectedAt: 'asc' },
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

  create(data: Prisma.ReconciliationDiscrepancyCreateInput): Promise<ReconciliationDiscrepancy> {
    return this.prisma.reconciliationDiscrepancy.create({ data });
  }
}
