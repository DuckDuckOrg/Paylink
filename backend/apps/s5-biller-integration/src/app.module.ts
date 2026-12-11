import { Module } from '@nestjs/common';
import { PlatformModule } from '@paylink/platform';
import { BillerCatalogModule } from './biller-catalog/biller-catalog.module';
import { BillerIntegrationModule } from './biller-integration/biller-integration.module';
import { DatabaseModule } from './database/database.module';
import { OutboxModule } from './outbox/outbox.module';

@Module({
  imports: [
    PlatformModule,
    DatabaseModule,
    BillerCatalogModule,
    BillerIntegrationModule,
    OutboxModule,
  ],
})
export class AppModule {}
