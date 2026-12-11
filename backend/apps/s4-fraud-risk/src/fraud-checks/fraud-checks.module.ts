import { Module } from '@nestjs/common';
import { RedisVelocityCounter } from './adapters/redis-velocity-counter.adapter';
import { AmountTierLimitFilter } from './amount-tier-limit-filter.service';
import { BlockedAccountFilter } from './blocked-account-filter.service';
import { FraudCheckController } from './fraud-check.controller';
import { FraudCheckPipeline } from './fraud-check-pipeline.service';
import { FraudCheckService } from './fraud-check.service';
import { FraudFilter } from './fraud-filter.service';
import { InternalFraudController } from './internal-fraud.controller';
import { LimitConfigService } from './limit-config-service.service';
import { AccountStatusPort } from './ports/account-status-port.port';
import { VelocityCounter } from './ports/velocity-counter.port';
import { AuditPort } from './ports/audit-port.port';
import {
  DailyAllowanceRepository,
  PrismaDailyAllowanceRepository,
} from './repositories/daily-allowance.repository';
import {
  LimitRuleRepository,
  PrismaLimitRuleRepository,
} from './repositories/limit-rule.repository';
import {
  PrismaVelocityBlockRepository,
  VelocityBlockRepository,
} from './repositories/velocity-block.repository';
import { VelocityFilter } from './velocity-filter.service';

@Module({
  controllers: [FraudCheckController, InternalFraudController],
  providers: [
    { provide: LimitRuleRepository, useClass: PrismaLimitRuleRepository },
    PrismaLimitRuleRepository,
    { provide: DailyAllowanceRepository, useClass: PrismaDailyAllowanceRepository },
    { provide: VelocityBlockRepository, useClass: PrismaVelocityBlockRepository },
    PrismaVelocityBlockRepository,
    { provide: VelocityCounter, useClass: RedisVelocityCounter },
    RedisVelocityCounter,
    PrismaDailyAllowanceRepository,
    FraudCheckService,
    FraudCheckPipeline,
    FraudFilter,
    VelocityFilter,
    BlockedAccountFilter,
    AmountTierLimitFilter,
    LimitConfigService,
    AccountStatusPort,
    AuditPort,
  ],
  exports: [LimitRuleRepository, DailyAllowanceRepository],
})
export class FraudChecksModule {}
