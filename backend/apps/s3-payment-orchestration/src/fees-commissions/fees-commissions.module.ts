import { Module } from '@nestjs/common';
import { ResilientHttpClient } from '@paylink/platform';
import { HttpBillerExistsAdapter } from './adapters/http-biller-exists.adapter';
import { CommissionCalculator } from './commission-calculator.service';
import { FeeCalculator } from './fee-calculator.service';
import { FeeRuleVersioningService } from './fee-rule-versioning-service.service';
import { FeesCommissionsController } from './fees-commissions.controller';
import { FeesCommissionsService } from './fees-commissions.service';
import { FlatFeeStrategy } from './flat-fee-strategy.service';
import { PercentWithFloorStrategy } from './percent-with-floor-strategy.service';
import { BillerExistsPort } from './ports/biller-exists.port';
import { UnitOfWork } from './ports/unit-of-work.port';
import { PromotionPolicy } from './promotion-policy.service';
import { QuoteFactory } from './quote-factory.service';
import {
  AgentCommissionRepository,
  PrismaAgentCommissionRepository,
} from './repositories/agent-commission.repository';
import {
  AuditRecordRepository,
  PrismaAuditRecordRepository,
} from './repositories/audit-record.repository';
import { FeeRuleRepository, PrismaFeeRuleRepository } from './repositories/fee-rule.repository';
import { PrismaFeesUnitOfWork } from './repositories/fees-unit-of-work';
import {
  FeeIdempotencyRepository,
  PrismaFeeIdempotencyRepository,
} from './repositories/idempotency-record.repository';
import {
  PrismaPromotionRepository,
  PromotionRepository,
} from './repositories/promotion.repository';
import { PrismaQuoteRepository, QuoteRepository } from './repositories/quote.repository';
import { RoundingPolicy } from './rounding-policy.service';
import { TieredFeeStrategy } from './tiered-fee-strategy.service';
import { ZeroFeeStrategy } from './zero-fee-strategy.service';

@Module({
  controllers: [FeesCommissionsController],
  providers: [
    { provide: ResilientHttpClient, useFactory: () => new ResilientHttpClient() },
    { provide: QuoteRepository, useClass: PrismaQuoteRepository },
    PrismaQuoteRepository,
    { provide: FeeRuleRepository, useClass: PrismaFeeRuleRepository },
    PrismaFeeRuleRepository,
    { provide: PromotionRepository, useClass: PrismaPromotionRepository },
    PrismaPromotionRepository,
    { provide: AgentCommissionRepository, useClass: PrismaAgentCommissionRepository },
    PrismaAgentCommissionRepository,
    { provide: FeeIdempotencyRepository, useClass: PrismaFeeIdempotencyRepository },
    PrismaFeeIdempotencyRepository,
    { provide: AuditRecordRepository, useClass: PrismaAuditRecordRepository },
    PrismaAuditRecordRepository,
    { provide: UnitOfWork, useClass: PrismaFeesUnitOfWork },
    PrismaFeesUnitOfWork,
    { provide: BillerExistsPort, useClass: HttpBillerExistsAdapter },
    HttpBillerExistsAdapter,
    FeesCommissionsService,
    FeeCalculator,
    FeeRuleVersioningService,
    FlatFeeStrategy,
    PercentWithFloorStrategy,
    TieredFeeStrategy,
    ZeroFeeStrategy,
    QuoteFactory,
    RoundingPolicy,
    CommissionCalculator,
    PromotionPolicy,
  ],
  exports: [
    QuoteRepository,
    FeeRuleRepository,
    PromotionRepository,
    AgentCommissionRepository,
    FeeCalculator,
    CommissionCalculator,
    QuoteFactory,
    RoundingPolicy,
  ],
})
export class FeesCommissionsModule {}
