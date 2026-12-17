import { Module } from '@nestjs/common';
import { PlatformModule } from '@paylink/platform';
import { DatabaseModule } from './database/database.module';
import { FraudChecksModule } from './fraud-checks/fraud-checks.module';
import { StepUpModule } from './step-up/step-up.module';

@Module({
  imports: [PlatformModule, DatabaseModule, FraudChecksModule, StepUpModule],
})
export class AppModule {}
