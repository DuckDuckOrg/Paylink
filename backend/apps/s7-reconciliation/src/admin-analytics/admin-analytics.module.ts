import { Module } from '@nestjs/common';
import { AdminAnalyticsController } from './admin-analytics.controller';
import { AdminAnalyticsService } from './admin-analytics.service';
import {
  PaymentAnalyticsRepository,
  PrismaPaymentAnalyticsRepository,
} from './repositories/payment-analytics.repository';
import { ReconProjectionConsumer } from './workers/recon-projection.consumer';
import { MessagingModule } from '../messaging/messaging.module';

@Module({
  imports: [MessagingModule],
  controllers: [AdminAnalyticsController],
  providers: [
    { provide: PaymentAnalyticsRepository, useClass: PrismaPaymentAnalyticsRepository },
    PrismaPaymentAnalyticsRepository,
    ReconProjectionConsumer,
    AdminAnalyticsService,
  ],
  exports: [PaymentAnalyticsRepository],
})
export class AdminAnalyticsModule {}
