import { Module } from '@nestjs/common';
import { UnknownResolutionService } from './unknown-resolution-service.service';
import { UnknownResolverWorker } from './workers/unknown-resolver-worker.worker';

@Module({
  providers: [UnknownResolutionService, UnknownResolverWorker],
})
export class UnknownResolutionModule {}
