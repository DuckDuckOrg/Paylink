import { Module } from '@nestjs/common';
import { ResilientHttpClient } from '@paylink/platform';
import { HttpAccountStatusAdapter } from './adapters/http-account-status.adapter';
import { RedisVelocityCounter } from './adapters/redis-velocity-counter.adapter';
import { RepositoryAuditAdapter } from './adapters/repository-audit.adapter';
import { RequestActorContextAdapter } from './adapters/request-actor-context.adapter';
import { AmountTierLimitFilter } from './amount-tier-limit-filter.service';
import { BlockedAccountFilter } from './blocked-account-filter.service';
import { FraudCheckController } from './fraud-check.controller';
import { FraudCheckPipeline } from './fraud-check-pipeline.service';
import { FraudCheckService } from './fraud-check.service';
import { InternalFraudController } from './internal-fraud.controller';
import { LimitConfigService } from './limit-config-service.service';
import { ActorContextPort } from './ports/actor-context.port';
import { AccountStatusPort } from './ports/account-status-port.port';
import { VelocityCounter } from './ports/velocity-counter.port';
import { AuditPort } from './ports/audit-port.port';
import { UnitOfWork } from './ports/unit-of-work.port';
import {
  AuditRecordRepository,
  PrismaAuditRecordRepository,
} from './repositories/audit-record.repository';
import {
  DailyAllowanceRepository,
  PrismaDailyAllowanceRepository,
} from './repositories/daily-allowance.repository';
import { PrismaFraudUnitOfWork } from './repositories/fraud-unit-of-work';
import {
  IdempotencyRecordRepository,
  PrismaIdempotencyRecordRepository,
} from './repositories/idempotency-record.repository';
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
    { provide: AuditRecordRepository, useClass: PrismaAuditRecordRepository },
    PrismaAuditRecordRepository,
    { provide: IdempotencyRecordRepository, useClass: PrismaIdempotencyRecordRepository },
    PrismaIdempotencyRecordRepository,
    { provide: UnitOfWork, useClass: PrismaFraudUnitOfWork },
    PrismaFraudUnitOfWork,
    { provide: ActorContextPort, useClass: RequestActorContextAdapter },
    RequestActorContextAdapter,
    FraudCheckService,
    FraudCheckPipeline,
    VelocityFilter,
    BlockedAccountFilter,
    AmountTierLimitFilter,
    LimitConfigService,
    { provide: AccountStatusPort, useClass: HttpAccountStatusAdapter },
    HttpAccountStatusAdapter,
    { provide: AuditPort, useClass: RepositoryAuditAdapter },
    RepositoryAuditAdapter,
    { provide: ResilientHttpClient, useFactory: () => new ResilientHttpClient() },
  ],
  exports: [LimitRuleRepository, DailyAllowanceRepository],
})
export class FraudChecksModule {}
