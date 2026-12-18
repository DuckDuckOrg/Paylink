import { Module } from '@nestjs/common';
import { InfrastructureModule } from '../common/infrastructure.module';
import { CommissionCalculator } from './commission-calculator.service';
import { FeeCalculator } from './fee-calculator.service';
import { FeeRuleVersioningService } from './fee-rule-versioning-service.service';
import { FeesCommissionsController } from './fees-commissions.controller';
import { FeesCommissionsService } from './fees-commissions.service';
import { FlatFeeStrategy } from './flat-fee-strategy.service';
import { PercentWithFloorStrategy } from './percent-with-floor-strategy.service';
import { FeesCommissionsPort } from './ports/fees-commissions-port.port';
import { PromotionPolicy } from './promotion-policy.service';
import { QuoteFactory } from './quote-factory.service';
import {
  AgentCommissionRepository,
  PrismaAgentCommissionRepository,
} from './repositories/agent-commission.repository';
import { FeeRuleRepository, PrismaFeeRuleRepository } from './repositories/fee-rule.repository';
import {
  PrismaPromotionRepository,
  PromotionRepository,
} from './repositories/promotion.repository';
import { PrismaQuoteRepository, QuoteRepository } from './repositories/quote.repository';
import { RoundingPolicy } from './rounding-policy.service';
import { TieredFeeStrategy } from './tiered-fee-strategy.service';
import { ZeroFeeStrategy } from './zero-fee-strategy.service';

@Module({
  imports: [InfrastructureModule],
  controllers: [FeesCommissionsController],
  providers: [
    { provide: QuoteRepository, useClass: PrismaQuoteRepository },
    PrismaQuoteRepository,
    { provide: FeeRuleRepository, useClass: PrismaFeeRuleRepository },
    PrismaFeeRuleRepository,
    { provide: PromotionRepository, useClass: PrismaPromotionRepository },
    PrismaPromotionRepository,
    { provide: AgentCommissionRepository, useClass: PrismaAgentCommissionRepository },
    PrismaAgentCommissionRepository,
    FeesCommissionsService,
    { provide: FeesCommissionsPort, useExisting: FeesCommissionsService },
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
    FeesCommissionsPort,
  ],
})
export class FeesCommissionsModule {}
