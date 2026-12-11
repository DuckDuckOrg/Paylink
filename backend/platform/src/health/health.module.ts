import { Module } from '@nestjs/common';
import { CacheModule } from '../cache/cache.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { ServiceBoardService } from './service-board.service';

@Module({
  imports: [CacheModule],
  controllers: [HealthController],
  providers: [HealthService, ServiceBoardService],
  exports: [HealthService, ServiceBoardService],
})
export class HealthModule {}
