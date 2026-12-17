import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  DiscrepanciesQueryDto,
  ReconciliationReportsQueryDto,
} from './dto/reconciliation.dto';
import { ReconciliationRunRepository } from './repositories/reconciliation-run.repository';
import type { ReconciliationRunSummary } from './repositories/reconciliation-run.repository';
import { ReconciliationDiscrepancyRepository } from './repositories/reconciliation-discrepancy.repository';
import type { ReconciliationDiscrepancyView } from './repositories/reconciliation-discrepancy.repository';
import { formatBusinessDate, requireBusinessDate } from '../common/business-day';
import { decodeCursor, encodeCursor } from '../common/keyset-cursor';

@Injectable()
export class ReconciliationService {
  constructor(
    protected readonly reconciliationRunRepository: ReconciliationRunRepository,
    protected readonly reconciliationDiscrepancyRepository: ReconciliationDiscrepancyRepository,
  ) {}

  async listReconciliationReports(query: ReconciliationReportsQueryDto) {
    const filter = {
      businessDate: query.businessDate
        ? requireBusinessDate(query.businessDate, 'businessDate')
        : undefined,
      billerId: query.billerId,
      status: query.status,
    };
    const cursor = query.cursor ? decodeCursor('reconciliation.reports', query.cursor) : undefined;

    const [page, total] = await Promise.all([
      this.reconciliationRunRepository.search({
        ...filter,
        limit: query.limit ?? 25,
        cursor: cursor ? { startedAt: cursor.at, runId: cursor.id } : undefined,
      }),
      this.reconciliationRunRepository.count(filter),
    ]);

    return {
      items: page.items.map((item) => this.runView(item)),
      nextCursor: page.nextCursor
        ? encodeCursor('reconciliation.reports', {
            at: page.nextCursor.startedAt,
            id: page.nextCursor.runId,
          })
        : null,
      total,
    };
  }

  async getReconciliationReport(runId: string) {
    const run = await this.reconciliationRunRepository.findById(runId);
    if (!run) {
      throw new NotFoundException('Reconciliation run not found');
    }

    const discrepancies = await this.reconciliationDiscrepancyRepository.findByRun(runId);
    const settlement = run.settlementRecord;

    return {
      runId: run.runId,
      runNo: run.runNo,
      billerId: run.billerId,
      businessDate: formatBusinessDate(run.businessDate),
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
      discrepancies: discrepancies.map((discrepancy) => this.discrepancyView(discrepancy)),
    };
  }

  async listReconciliationDiscrepancies(query: DiscrepanciesQueryDto) {
    const filter = {
      runId: query.runId,
      status: query.status,
      discrepancyType: query.type,
      paymentRef: query.paymentRef,
    };
    const cursor = query.cursor
      ? decodeCursor('reconciliation.discrepancies', query.cursor)
      : undefined;

    const [page, total] = await Promise.all([
      this.reconciliationDiscrepancyRepository.search({
        ...filter,
        limit: query.limit ?? 25,
        cursor: cursor ? { detectedAt: cursor.at, discrepancyId: cursor.id } : undefined,
      }),
      this.reconciliationDiscrepancyRepository.count(filter),
    ]);

    return {
      items: page.items.map((discrepancy) => this.discrepancyView(discrepancy)),
      nextCursor: page.nextCursor
        ? encodeCursor('reconciliation.discrepancies', {
            at: page.nextCursor.detectedAt,
            id: page.nextCursor.discrepancyId,
          })
        : null,
      total,
    };
  }

  private runView({ run, settlementTotalEgp, discrepancyCount }: ReconciliationRunSummary) {
    return {
      runId: run.runId,
      runNo: run.runNo,
      billerId: run.billerId,
      businessDate: formatBusinessDate(run.businessDate),
      status: run.status,
      settlementTotalEgp: settlementTotalEgp.toFixed(2),
      discrepancyCount,
      generatedAt: (run.completedAt ?? run.startedAt).toISOString(),
      completedAt: run.completedAt?.toISOString() ?? null,
    };
  }

  private discrepancyView(discrepancy: ReconciliationDiscrepancyView) {
    return {
      discrepancyId: discrepancy.discrepancyId,
      runId: discrepancy.runId,
      paymentRef: discrepancy.paymentRef,
      discrepancyType: discrepancy.discrepancyType,
      status: discrepancy.status,
      detectedAt: discrepancy.detectedAt.toISOString(),
      resolvedByStaffId: discrepancy.resolvedByStaffId,
      resolutionNotes: discrepancy.resolutionNotes,
    };
  }
}
