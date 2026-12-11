import { Injectable } from '@nestjs/common';
import type { ReconciliationRun, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class ReconciliationRunRepository {
  abstract findById(id: string): Promise<ReconciliationRun | null>;
  abstract findMany(args?: Prisma.ReconciliationRunFindManyArgs): Promise<ReconciliationRun[]>;
  abstract create(data: Prisma.ReconciliationRunCreateInput): Promise<ReconciliationRun>;
}

@Injectable()
export class PrismaReconciliationRunRepository extends ReconciliationRunRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<ReconciliationRun | null> {
    return this.prisma.reconciliationRun.findUnique({ where: { runId: id } });
  }
  findMany(args?: Prisma.ReconciliationRunFindManyArgs): Promise<ReconciliationRun[]> {
    return this.prisma.reconciliationRun.findMany(args);
  }

  create(data: Prisma.ReconciliationRunCreateInput): Promise<ReconciliationRun> {
    return this.prisma.reconciliationRun.create({ data });
  }
}
