import { Module } from '@nestjs/common';
import { ResilientHttpClient } from '@paylink/platform';
import { OutboxModule } from '../outbox/outbox.module';
import { FeesCommissionsModule } from '../fees-commissions/fees-commissions.module';
import { InfrastructureModule } from '../common/infrastructure.module';
import { OutboxServiceAdapter } from './adapters/outbox-service.adapter';
import { HttpBillerCatalogAdapter } from './adapters/http-biller-catalog.adapter';
import { HttpBillerIntegrationAdapter } from './adapters/http-biller-integration.adapter';
import { HttpFraudCheckAdapter } from './adapters/http-fraud-check.adapter';
import { HttpLedgerAdapter } from './adapters/http-ledger.adapter';
import { HttpManualBlockAdapter } from './adapters/http-manual-block.adapter';
import { HttpRefundResumeAdapter } from './adapters/http-refund-resume.adapter';
import { HttpVelocityBlockAdapter } from './adapters/http-velocity-block.adapter';
import { HttpWalletLookupAdapter } from './adapters/http-wallet-lookup.adapter';
import { BusinessCalendar } from './business-calendar.service';
import { PaymentActorGuard } from './payment-actor.guard';
import { PaymentAnalyticsProjector } from './payment-analytics.projector';
import { PaymentBlockPolicy } from './payment-block-policy.service';
import { PaymentClosedPolicy } from './payment-closed-policy.service';
import { PaymentFundsService } from './payment-funds.service';
import { PaymentReferenceGenerator } from './payment-reference-generator.service';
import { PaymentSearchService } from './payment-search-service.service';
import { PaymentStateMachine } from './payment-state-machine.service';
import { PaymentTransactionManager } from './payment-transaction-manager.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { BillerCatalogPort } from './ports/biller-catalog-port.port';
import { BillerIntegrationPort } from './ports/biller-integration-port.port';
import { FraudCheckPort } from './ports/fraud-check-port.port';
import { LedgerPort } from './ports/ledger-port.port';
import { ManualBlockPort } from './ports/manual-block.port';
import { OutboxPort } from './ports/outbox-port.port';
import { RefundResumePort } from './ports/refund-resume.port';
import { VelocityBlockPort } from './ports/velocity-block.port';
import { WalletLookupPort } from './ports/wallet-lookup.port';
import { PaymentRepository, PrismaPaymentRepository } from './repositories/payment.repository';
import {
  PaymentRetryRepository,
  PrismaPaymentRetryRepository,
} from './repositories/payment-retry.repository';
import {
  PaymentStateHistoryRepository,
  PrismaPaymentStateHistoryRepository,
} from './repositories/payment-state-history.repository';
import {
  PrismaRefundRecordRepository,
  RefundRecordRepository,
} from './repositories/refund-record.repository';
import {
  PrismaRefundRequestRepository,
  RefundRequestRepository,
} from './repositories/refund-request.repository';
import {
  PrismaRefundRecoveryRepository,
  RefundRecoveryRepository,
} from './repositories/refund-recovery.repository';
import {
  PrismaProcessedEventRepository,
  ProcessedEventRepository,
} from './repositories/processed-event.repository';
import { RefundCompletionPort, RefundCompletionService } from './refund-completion.service';
import { SagaCoordinator } from './saga-coordinator.service';
import { PrismaSagaRepository, SagaRepository } from './repositories/saga.repository';
import { RetryPolicy } from './retry-policy.service';
import { RefundRecoveryWorker } from './workers/refund-recovery.worker';

@Module({
  imports: [FeesCommissionsModule, OutboxModule, InfrastructureModule],
  controllers: [PaymentsController],
  providers: [
    { provide: PaymentRepository, useClass: PrismaPaymentRepository },
    PrismaPaymentRepository,
    { provide: PaymentRetryRepository, useClass: PrismaPaymentRetryRepository },
    PrismaPaymentRetryRepository,
    {
      provide: PaymentStateHistoryRepository,
      useClass: PrismaPaymentStateHistoryRepository,
    },
    PrismaPaymentStateHistoryRepository,
    {
      provide: RefundRecoveryRepository,
      useClass: PrismaRefundRecoveryRepository,
    },
    PrismaRefundRecoveryRepository,
    { provide: RefundRecordRepository, useClass: PrismaRefundRecordRepository },
    PrismaRefundRecordRepository,
    { provide: RefundRequestRepository, useClass: PrismaRefundRequestRepository },
    PrismaRefundRequestRepository,
    { provide: SagaRepository, useClass: PrismaSagaRepository },
    PrismaSagaRepository,
    { provide: ProcessedEventRepository, useClass: PrismaProcessedEventRepository },
    PrismaProcessedEventRepository,
    { provide: OutboxPort, useClass: OutboxServiceAdapter },
    OutboxServiceAdapter,
    PaymentAnalyticsProjector,
    PaymentActorGuard,
    SagaCoordinator,
    PaymentsService,
    PaymentFundsService,
    PaymentStateMachine,
    PaymentReferenceGenerator,
    PaymentTransactionManager,
    PaymentSearchService,
    PaymentClosedPolicy,
    RefundCompletionService,
    { provide: RefundCompletionPort, useExisting: RefundCompletionService },
    PaymentBlockPolicy,
    RetryPolicy,
    BusinessCalendar,
    { provide: BillerCatalogPort, useClass: HttpBillerCatalogAdapter },
    { provide: BillerIntegrationPort, useClass: HttpBillerIntegrationAdapter },
    { provide: FraudCheckPort, useClass: HttpFraudCheckAdapter },
    { provide: LedgerPort, useClass: HttpLedgerAdapter },
    { provide: WalletLookupPort, useClass: HttpWalletLookupAdapter },
    { provide: ResilientHttpClient, useFactory: () => new ResilientHttpClient() },
    { provide: RefundResumePort, useClass: HttpRefundResumeAdapter },
    { provide: ManualBlockPort, useClass: HttpManualBlockAdapter },
    HttpManualBlockAdapter,
    { provide: VelocityBlockPort, useClass: HttpVelocityBlockAdapter },
    HttpVelocityBlockAdapter,
    RefundRecoveryWorker,
  ],
  exports: [
    PaymentRepository,
    PaymentRetryRepository,
    PaymentsService,
    PaymentFundsService,
    PaymentActorGuard,
    PaymentTransactionManager,
    SagaRepository,
    ProcessedEventRepository,
    BillerCatalogPort,
    BillerIntegrationPort,
    OutboxPort,
    BusinessCalendar,
    RetryPolicy,
    InfrastructureModule,
  ],
})
export class PaymentsModule {}
