import { Injectable, NotImplementedException } from '@nestjs/common';
import { SettlementRecordRepository } from './repositories/settlement-record.repository';
import type {
  DailyTotalsQueryDto,
  DiscrepanciesQueryDto,
  ReconciliationReportsQueryDto,
} from './dto/reconciliation.dto';

@Injectable()
export class ReconciliationService {
  constructor(protected readonly repository: SettlementRecordRepository) {}

  async listReconciliationReports(_query: ReconciliationReportsQueryDto): Promise<never> {
    throw new NotImplementedException('reconciliation.reports.list');
  }

  async getReconciliationReport(_runId: string): Promise<never> {
    throw new NotImplementedException('reconciliation.reports.get');
  }

  async listReconciliationDiscrepancies(_query: DiscrepanciesQueryDto): Promise<never> {
    throw new NotImplementedException('reconciliation.discrepancies.list');
  }

  async getDailyTotals(_query: DailyTotalsQueryDto): Promise<never> {
    throw new NotImplementedException('analytics.dailyTotals');
  }
}
