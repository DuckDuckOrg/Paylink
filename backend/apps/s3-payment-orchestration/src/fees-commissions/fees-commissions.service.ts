import { Injectable, NotImplementedException } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { Quote } from '@prisma/client';
import { CommissionCalculator } from './commission-calculator.service';
import { FeeCalculator } from './fee-calculator.service';
import { FeesCommissionsPort, type QuoteCommand } from './ports/fees-commissions-port.port';
import { QuoteFactory } from './quote-factory.service';
import { QuoteRepository } from './repositories/quote.repository';
import type {
  CreateFeeRuleRequestDto,
  CreatePromotionRequestDto,
  FeeRulesQueryDto,
  PromotionsQueryDto,
  UpdatePromotionRequestDto,
} from './dto/fees-commissions.dto';

@Injectable()
export class FeesCommissionsService extends FeesCommissionsPort {
  constructor(
    protected readonly repository: QuoteRepository,
    private readonly fees: FeeCalculator,
    private readonly quotes: QuoteFactory,
    private readonly commissions: CommissionCalculator,
  ) {
    super();
  }

  async quote(command: QuoteCommand): Promise<Quote> {
    const calculation = await this.fees.calculate(command.billerId, command.amount, command.at);
    return this.repository.create(
      this.quotes.create({
        customerId: command.customerId,
        billerServiceId: command.billerServiceId,
        amount: command.amount,
        fee: calculation.fee,
        rule: calculation.effectiveRule,
        promotionId: calculation.promotionId,
        payloadHash: command.payloadHash,
        now: command.at,
      }),
    );
  }

  async calculateCommission(fee: Money, agentId: string): Promise<Money> {
    return this.commissions.calculate(fee, agentId);
  }

  async listFeeRules(_query: FeeRulesQueryDto): Promise<never> {
    throw new NotImplementedException('fees.list');
  }

  async createFeeRule(_request: CreateFeeRuleRequestDto): Promise<never> {
    throw new NotImplementedException('fees.create');
  }

  async listPromotions(_query: PromotionsQueryDto): Promise<never> {
    throw new NotImplementedException('promotions.list');
  }

  async createPromotion(_request: CreatePromotionRequestDto): Promise<never> {
    throw new NotImplementedException('promotions.create');
  }

  async updatePromotion(_promotionId: string, _request: UpdatePromotionRequestDto): Promise<never> {
    throw new NotImplementedException('promotions.update');
  }
}
