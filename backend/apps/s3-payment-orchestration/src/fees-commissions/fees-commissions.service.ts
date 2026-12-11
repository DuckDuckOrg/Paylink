import { Injectable, NotImplementedException } from '@nestjs/common';
import { QuoteRepository } from './repositories/quote.repository';
import type {
  CreateFeeRuleRequestDto,
  CreatePromotionRequestDto,
  FeeRulesQueryDto,
  PromotionsQueryDto,
  UpdatePromotionRequestDto,
} from './dto/fees-commissions.dto';

@Injectable()
export class FeesCommissionsService {
  constructor(protected readonly repository: QuoteRepository) {}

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
