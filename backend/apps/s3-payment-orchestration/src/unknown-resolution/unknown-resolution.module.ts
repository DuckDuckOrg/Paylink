import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { UnknownResolutionService } from './unknown-resolution-service.service';
import { UnknownResolverWorker } from './workers/unknown-resolver-worker.worker';

@Module({
  imports: [PaymentsModule],
  providers: [UnknownResolutionService, UnknownResolverWorker],
})
export class UnknownResolutionModule {}
