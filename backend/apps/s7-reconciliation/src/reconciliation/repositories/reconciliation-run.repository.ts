import { Injectable } from '@nestjs/common';
import type { ReconciliationRun, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class ReconciliationRunRepository {
  abstract save(run: ReconciliationRun): Promise<ReconciliationRun>;
  abstract findById(id: string): Promise<ReconciliationRun | null>;
  abstract findByDate(date: Date, billerId: string): Promise<ReconciliationRun[]>;
  abstract findMany(args?: Prisma.ReconciliationRunFindManyArgs): Promise<ReconciliationRun[]>;
  abstract create(data: Prisma.ReconciliationRunCreateInput): Promise<ReconciliationRun>;
}

@Injectable()
export class PrismaReconciliationRunRepository extends ReconciliationRunRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(run: ReconciliationRun): Promise<ReconciliationRun> {
    const { runId, ...data } = run;
    return this.prisma.reconciliationRun.upsert({
      where: { runId },
      update: data,
      create: run,
    });
  }

  findById(id: string): Promise<ReconciliationRun | null> {
    return this.prisma.reconciliationRun.findUnique({ where: { runId: id } });
  }

  findByDate(date: Date, billerId: string): Promise<ReconciliationRun[]> {
    return this.prisma.reconciliationRun.findMany({
      where: { businessDate: date, billerId },
      orderBy: { runNo: 'desc' },
    });
  }
  findMany(args?: Prisma.ReconciliationRunFindManyArgs): Promise<ReconciliationRun[]> {
    return this.prisma.reconciliationRun.findMany(args);
  }

  create(data: Prisma.ReconciliationRunCreateInput): Promise<ReconciliationRun> {
    return this.prisma.reconciliationRun.create({ data });
  }
}
