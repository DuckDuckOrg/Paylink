import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration';
import { validationSchema } from './config/validation.schema';
import { CacheModule } from './infrastructure/cache/cache.module';
import { DatabaseModule } from './infrastructure/database/database.module';
import { HealthModule } from './health/health.module';
import { AccessSecurityModule } from './subsystems/s1-access-security/access-security.module';
import { AccountLedgerModule } from './subsystems/s2-account-ledger/account-ledger.module';
import { PaymentOrchestrationModule } from './subsystems/s3-payment-orchestration/payment-orchestration.module';
import { FraudRiskModule } from './subsystems/s4-fraud-risk/fraud-risk.module';
import { BillerModule } from './subsystems/s5-biller-catalog-integration/biller.module';
import { NotificationModule } from './subsystems/s6-notification/notification.module';
import { ReconciliationModule } from './subsystems/s7-reconciliation-reporting/reconciliation.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema,
      validationOptions: { allowUnknown: true, abortEarly: true },
    }),
    DatabaseModule,
    CacheModule,
    HealthModule,
    AccessSecurityModule,
    AccountLedgerModule,
    PaymentOrchestrationModule,
    FraudRiskModule,
    BillerModule,
    NotificationModule,
    ReconciliationModule,
  ],
})
export class AppModule {}
