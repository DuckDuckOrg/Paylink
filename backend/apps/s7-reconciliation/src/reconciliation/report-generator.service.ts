import { Injectable, NotFoundException } from '@nestjs/common';
import { ReconciliationRunRepository } from './repositories/reconciliation-run.repository';
import { ReconciliationDiscrepancyRepository } from './repositories/reconciliation-discrepancy.repository';
import { discrepancyView } from './domain/reconciliation-view';

/**
 * Builds the reviewable reconciliation report from S7's read repositories.
 * It never queries Prisma directly and never mutates balances.
 */
@Injectable()
export class ReportGenerator {
  constructor(
    private readonly runs: ReconciliationRunRepository,
    private readonly discrepancies: ReconciliationDiscrepancyRepository,
  ) {}

  async getReport(runId: string) {
    const run = await this.runs.findById(runId);
    if (!run) {
      throw new NotFoundException('Reconciliation run not found');
    }

    const discrepancies = await this.discrepancies.findByRun(runId);
    const settlement = run.settlementRecord;

    return {
      runId: run.runId,
      runNo: run.runNo,
      billerId: run.billerId,
      businessDate: run.businessDate.toISOString().slice(0, 10),
      status: run.status,
      settlementTotalEgp: settlement.totalEgp.toFixed(2),
      discrepancyCount: discrepancies.length,
      generatedAt: (run.completedAt ?? run.startedAt).toISOString(),
      completedAt: run.completedAt?.toISOString() ?? null,
      settlementRecord: {
        fileName: settlement.fileName,
        totalEgp: settlement.totalEgp.toFixed(2),
        importedAt: settlement.importedAt.toISOString(),
        status: settlement.status,
      },
      discrepancies: discrepancies.map((discrepancy) => discrepancyView(discrepancy)),
    };
  }
}
