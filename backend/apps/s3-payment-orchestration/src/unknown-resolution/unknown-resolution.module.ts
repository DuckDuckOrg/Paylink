import { Module } from '@nestjs/common';
import { EscalationNotifier } from '../payments/ports/escalation-notifier.port';
import { PaymentQueryPort } from '../payments/ports/payment-query-port.port';
import { PaymentResultPort } from '../payments/ports/payment-result-port.port';
import { PaymentsModule } from '../payments/payments.module';
import { RequeryScheduler } from '../payments/requery-scheduler.service';
import { EscalationService } from '../payments/escalation-service.service';
import { BillerPaymentQueryAdapter } from './adapters/biller-payment-query.adapter';
import { OutboxEscalationNotifier } from './adapters/outbox-escalation-notifier.adapter';
import { PaymentResultAdapter } from './adapters/payment-result.adapter';
import { UnknownResolutionController } from './unknown-resolution.controller';
import { UnknownResolutionService } from './unknown-resolution-service.service';
import { UnknownResolverWorker } from './workers/unknown-resolver-worker.worker';

/**
 * The Unknown-resolution feature owns the support route, the resolver worker
 * and the adapters that connect S3's ports to the biller hub, the payment
 * result path and the outbox. It imports PaymentsModule for the shared money
 * and transaction providers; PaymentsModule never imports it back.
 */
@Module({
  imports: [PaymentsModule],
  controllers: [UnknownResolutionController],
  providers: [
    UnknownResolutionService,
    RequeryScheduler,
    EscalationService,
    UnknownResolverWorker,
    BillerPaymentQueryAdapter,
    { provide: PaymentQueryPort, useExisting: BillerPaymentQueryAdapter },
    PaymentResultAdapter,
    { provide: PaymentResultPort, useExisting: PaymentResultAdapter },
    OutboxEscalationNotifier,
    { provide: EscalationNotifier, useExisting: OutboxEscalationNotifier },
  ],
})
export class UnknownResolutionModule {}
