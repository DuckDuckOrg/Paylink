import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ReconciliationService } from './reconciliation.service';
import { DiscrepanciesQueryDto, ReconciliationReportsQueryDto } from './dto/reconciliation.dto';

@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Get('reports')
  listReconciliationReports(@Query() query: ReconciliationReportsQueryDto): Promise<unknown> {
    return this.reconciliation.listReconciliationReports(query);
  }

  @Get('reports/:runId')
  getReconciliationReport(@Param('runId', new ParseUUIDPipe()) runId: string): Promise<unknown> {
    return this.reconciliation.getReconciliationReport(runId);
  }

  @Get('discrepancies')
  listReconciliationDiscrepancies(@Query() query: DiscrepanciesQueryDto): Promise<unknown> {
    return this.reconciliation.listReconciliationDiscrepancies(query);
  }
}
