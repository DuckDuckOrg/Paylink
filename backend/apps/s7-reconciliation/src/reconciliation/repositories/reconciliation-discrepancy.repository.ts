import { Injectable } from '@nestjs/common';
import type { ReconciliationDiscrepancy, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class ReconciliationDiscrepancyRepository {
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
