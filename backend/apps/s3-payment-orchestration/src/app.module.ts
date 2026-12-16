import { Module } from '@nestjs/common';
import { PlatformModule } from '@paylink/platform';
import { DatabaseModule } from './database/database.module';
import { FeesCommissionsModule } from './fees-commissions/fees-commissions.module';
import { OutboxModule } from './outbox/outbox.module';
import { PaymentsModule } from './payments/payments.module';
import { StepUpModule } from './step-up/step-up.module';
import { UnknownResolutionModule } from './unknown-resolution/unknown-resolution.module';

@Module({
  imports: [
    PlatformModule,
    DatabaseModule,
    PaymentsModule,
    OutboxModule,
    FeesCommissionsModule,
    UnknownResolutionModule,
    StepUpModule,
  ],
})
export class AppModule {}
