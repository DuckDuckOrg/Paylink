import { Module } from '@nestjs/common';
import { AquaCoSettlementParser } from './adapters/aqua-co-settlement-parser.adapter';
import { ElectroCoSettlementParser } from './adapters/electro-co-settlement-parser.adapter';
import { NetCoSettlementParser } from './adapters/net-co-settlement-parser.adapter';
import { SettlementFileParser } from './adapters/settlement-file-parser.adapter';
import { TopUpNetSettlementParser } from './adapters/top-up-net-settlement-parser.adapter';
import { DiscrepancyClassifier } from './discrepancy-classifier.service';
import { PaymentReadPort } from './ports/payment-read-port.port';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationEngine } from './reconciliation-engine.service';
import { ReconciliationService } from './reconciliation.service';
import {
  PrismaReconciliationDiscrepancyRepository,
  ReconciliationDiscrepancyRepository,
} from './repositories/reconciliation-discrepancy.repository';
import {
  PrismaReconciliationRunRepository,
  ReconciliationRunRepository,
} from './repositories/reconciliation-run.repository';
import {
  PrismaSettlementRecordRepository,
  SettlementRecordRepository,
} from './repositories/settlement-record.repository';
import { ReportGenerator } from './report-generator.service';
import { ReconciliationSchedulerWorker } from './workers/reconciliation-scheduler-worker.worker';
import { SettlementFileImporter } from './workers/settlement-file-importer.worker';

@Module({
  controllers: [ReconciliationController],
  providers: [
    {
      provide: SettlementRecordRepository,
      useClass: PrismaSettlementRecordRepository,
    },
    PrismaSettlementRecordRepository,
    {
      provide: ReconciliationRunRepository,
      useClass: PrismaReconciliationRunRepository,
    },
    PrismaReconciliationRunRepository,
    {
      provide: ReconciliationDiscrepancyRepository,
      useClass: PrismaReconciliationDiscrepancyRepository,
    },
    PrismaReconciliationDiscrepancyRepository,
    ReconciliationService,
    ReconciliationEngine,
    DiscrepancyClassifier,
    ReportGenerator,
    SettlementFileParser,
    AquaCoSettlementParser,
    ElectroCoSettlementParser,
    NetCoSettlementParser,
    TopUpNetSettlementParser,
    PaymentReadPort,
    ReconciliationSchedulerWorker,
    SettlementFileImporter,
  ],
  exports: [
    SettlementRecordRepository,
    ReconciliationRunRepository,
    ReconciliationDiscrepancyRepository,
  ],
})
export class ReconciliationModule {}
