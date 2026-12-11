import { Module } from '@nestjs/common';
import { PlatformModule } from '@paylink/platform';
import { AccountLedgerModule } from './account-ledger/account-ledger.module';
import { AuditTrailModule } from './audit-trail/audit-trail.module';
import { DatabaseModule } from './database/database.module';

@Module({
  imports: [PlatformModule, DatabaseModule, AccountLedgerModule, AuditTrailModule],
})
export class AppModule {}
