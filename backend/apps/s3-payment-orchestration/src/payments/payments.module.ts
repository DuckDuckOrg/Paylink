import { Module } from '@nestjs/common';
import { ResilientHttpClient } from '@paylink/platform';
import { HttpManualBlockAdapter } from './adapters/http-manual-block.adapter';
import { HttpRefundResumeAdapter } from './adapters/http-refund-resume.adapter';
import { HttpVelocityBlockAdapter } from './adapters/http-velocity-block.adapter';
import { BusinessCalendar } from './business-calendar.service';
import { EscalationService } from './escalation-service.service';
import { IdempotencyStore } from './idempotency-store.service';
import { PaymentBlockPolicy } from './payment-block-policy.service';
import { PaymentClosedPolicy } from './payment-closed-policy.service';
import { PaymentReferenceGenerator } from './payment-reference-generator.service';
import { PaymentSearchService } from './payment-search-service.service';
import { PaymentStateMachine } from './payment-state-machine.service';
import { PaymentTransactionManager } from './payment-transaction-manager.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { AuditPort } from './ports/audit-port.port';
import { BillerCatalogPort } from './ports/biller-catalog-port.port';
import { BillerIntegrationPort } from './ports/biller-integration-port.port';
import { EscalationNotifier } from './ports/escalation-notifier.port';
import { FraudCheckPort } from './ports/fraud-check-port.port';
import { LedgerPort } from './ports/ledger-port.port';
import { ManualBlockPort } from './ports/manual-block.port';
import { OutboxPort } from './ports/outbox-port.port';
import { PaymentQueryPort } from './ports/payment-query-port.port';
import { PaymentResultPort } from './ports/payment-result-port.port';
import { RefundResumePort } from './ports/refund-resume.port';
import { VelocityBlockPort } from './ports/velocity-block.port';
import {
  IdempotencyRecordRepository,
  PrismaIdempotencyRecordRepository,
} from './repositories/idempotency-record.repository';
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
  PrismaRefundRecoveryRepository,
  RefundRecoveryRepository,
} from './repositories/refund-recovery.repository';
import { RequeryScheduler } from './requery-scheduler.service';
import { SagaCoordinator } from './saga-coordinator.service';
import { PrismaSagaRepository, SagaRepository } from './repositories/saga.repository';
import { RetryPolicy } from './retry-policy.service';
import { RefundRecoveryWorker } from './workers/refund-recovery.worker';

@Module({
  controllers: [PaymentsController],
  providers: [
    { provide: PaymentRepository, useClass: PrismaPaymentRepository },
    PrismaPaymentRepository,
    { provide: PaymentRetryRepository, useClass: PrismaPaymentRetryRepository },
    PrismaPaymentRetryRepository,
    {
      provide: IdempotencyRecordRepository,
      useClass: PrismaIdempotencyRecordRepository,
    },
    PrismaIdempotencyRecordRepository,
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
    { provide: SagaRepository, useClass: PrismaSagaRepository },
    PrismaSagaRepository,
    SagaCoordinator,
    PaymentsService,
    PaymentStateMachine,
    PaymentReferenceGenerator,
    PaymentTransactionManager,
    PaymentSearchService,
    PaymentClosedPolicy,
    PaymentBlockPolicy,
    IdempotencyStore,
    RetryPolicy,
    RequeryScheduler,
    EscalationService,
    BusinessCalendar,
    AuditPort,
    BillerCatalogPort,
    BillerIntegrationPort,
    EscalationNotifier,
    FraudCheckPort,
    LedgerPort,
    OutboxPort,
    PaymentQueryPort,
    PaymentResultPort,
    { provide: ResilientHttpClient, useFactory: () => new ResilientHttpClient() },
    { provide: RefundResumePort, useClass: HttpRefundResumeAdapter },
    { provide: ManualBlockPort, useClass: HttpManualBlockAdapter },
    HttpManualBlockAdapter,
    { provide: VelocityBlockPort, useClass: HttpVelocityBlockAdapter },
    HttpVelocityBlockAdapter,
    RefundRecoveryWorker,
  ],
  exports: [PaymentRepository, PaymentRetryRepository, IdempotencyRecordRepository],
})
export class PaymentsModule {}
