import { Module } from '@nestjs/common';
import { AquaCoSettlementParser } from './adapters/aqua-co-settlement-parser.adapter';
import { CanonicalCsvSettlementParser } from './adapters/canonical-csv-settlement-parser.adapter';
import { ElectroCoSettlementParser } from './adapters/electro-co-settlement-parser.adapter';
import { NetCoSettlementParser } from './adapters/net-co-settlement-parser.adapter';
import { TopUpNetSettlementParser } from './adapters/top-up-net-settlement-parser.adapter';
import { DiscrepancyClassifier } from './discrepancy-classifier.service';
import { PaymentReadPort } from './ports/payment-read-port.port';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationEngine } from './reconciliation-engine.service';
import { ReconciliationService } from './reconciliation.service';
import { SettlementParserRegistry } from './settlement-parser-registry.service';
import { PrismaPaymentProjectionRepository } from './repositories/payment-projection.repository';
import {
  PrismaReconciliationDiscrepancyRepository,
  ReconciliationDiscrepancyRepository,
} from './repositories/reconciliation-discrepancy.repository';
import {
  PrismaReconciliationRunRepository,
  ReconciliationRunRepository,
} from './repositories/reconciliation-run.repository';
import {
  PrismaSettlementLineRepository,
  SettlementLineRepository,
} from './repositories/settlement-line.repository';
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
      provide: SettlementLineRepository,
      useClass: PrismaSettlementLineRepository,
    },
    PrismaSettlementLineRepository,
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
    {
      provide: PaymentReadPort,
      useClass: PrismaPaymentProjectionRepository,
    },
    PrismaPaymentProjectionRepository,
    CanonicalCsvSettlementParser,
    AquaCoSettlementParser,
    ElectroCoSettlementParser,
    NetCoSettlementParser,
    TopUpNetSettlementParser,
    SettlementParserRegistry,
    ReconciliationService,
    ReconciliationEngine,
    DiscrepancyClassifier,
    ReportGenerator,
    ReconciliationSchedulerWorker,
    SettlementFileImporter,
  ],
  exports: [
    SettlementRecordRepository,
    SettlementLineRepository,
    ReconciliationRunRepository,
    ReconciliationDiscrepancyRepository,
  ],
})
export class ReconciliationModule {}
