import { Module } from '@nestjs/common';
import { PlatformModule } from '@paylink/platform';
import { AdminAnalyticsModule } from './admin-analytics/admin-analytics.module';
import { DatabaseModule } from './database/database.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';

@Module({
  imports: [PlatformModule, DatabaseModule, ReconciliationModule, AdminAnalyticsModule],
})
export class AppModule {}
