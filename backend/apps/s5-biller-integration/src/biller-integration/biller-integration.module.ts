import { Module } from '@nestjs/common';
import { BillerCatalogModule } from '../biller-catalog/biller-catalog.module';
import { AquaCoAdapter } from './adapters/aqua-co-adapter.adapter';
import { ElectroCoAdapter } from './adapters/electro-co-adapter.adapter';
import { NetCoBatchAdapter } from './adapters/net-co-batch-adapter.adapter';
import { TopUpNetAdapter } from './adapters/top-up-net-adapter.adapter';
import { BillerAdapterFactory } from './biller-adapter-factory.service';
import { CallbackDeduplicator } from './callback-deduplicator.service';
import { BillerIntegrationService } from './biller-integration.service';
import { InternalBillerIntegrationController } from './internal-biller-integration.controller';
import { InternalCallbackController } from './internal-callback.controller';
import { NetCoCsvCodec } from './net-co-csv-codec.service';
import { BillerHttpClient, HttpBillerClient } from './ports/biller-http-client.port';
import {
  BatchFileRepository,
  PrismaBatchFileRepository,
} from './repositories/batch-file.repository';
import {
  BatchItemRepository,
  PrismaBatchItemRepository,
} from './repositories/batch-item.repository';
import {
  BillerCallRepository,
  PrismaBillerCallRepository,
} from './repositories/biller-call.repository';
import {
  BillerEventRepository,
  PrismaBillerEventRepository,
} from './repositories/biller-event.repository';
import { ResilienceGuard } from './resilience-guard.service';
import { BatchSchedulerWorker } from './workers/batch-scheduler-worker.worker';

@Module({
  imports: [BillerCatalogModule],
  controllers: [InternalCallbackController, InternalBillerIntegrationController],
  providers: [
    { provide: BatchFileRepository, useClass: PrismaBatchFileRepository },
    PrismaBatchFileRepository,
    { provide: BatchItemRepository, useClass: PrismaBatchItemRepository },
    PrismaBatchItemRepository,
    { provide: BillerCallRepository, useClass: PrismaBillerCallRepository },
    PrismaBillerCallRepository,
    { provide: BillerEventRepository, useClass: PrismaBillerEventRepository },
    PrismaBillerEventRepository,
    { provide: BillerHttpClient, useClass: HttpBillerClient },
    HttpBillerClient,
    BillerAdapterFactory,
    AquaCoAdapter,
    ElectroCoAdapter,
    NetCoBatchAdapter,
    TopUpNetAdapter,
    NetCoCsvCodec,
    CallbackDeduplicator,
    ResilienceGuard,
    BillerIntegrationService,
    BatchSchedulerWorker,
  ],
  exports: [BatchFileRepository, BatchItemRepository, BillerCallRepository, BillerEventRepository],
})
export class BillerIntegrationModule {}
