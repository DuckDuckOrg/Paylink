import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { FeesCommissionsService } from './fees-commissions.service';
import {
  CreateFeeRuleRequestDto,
  CreatePromotionRequestDto,
  FeeRulesQueryDto,
  PromotionsQueryDto,
  UpdatePromotionRequestDto,
} from './dto/fees-commissions.dto';

@Controller('admin')
export class FeesCommissionsController {
  constructor(private readonly fees: FeesCommissionsService) {}

  @Get('fee-rules')
  listFeeRules(@Query() query: FeeRulesQueryDto): Promise<unknown> {
    return this.fees.listFeeRules(query);
  }

  @Post('fee-rules')
  createFeeRule(@Body() body: CreateFeeRuleRequestDto): Promise<unknown> {
    return this.fees.createFeeRule(body);
  }

  @Get('promotions')
  listPromotions(@Query() query: PromotionsQueryDto): Promise<unknown> {
    return this.fees.listPromotions(query);
  }

  @Post('promotions')
  createPromotion(@Body() body: CreatePromotionRequestDto): Promise<unknown> {
    return this.fees.createPromotion(body);
  }

  @Patch('promotions/:promotionId')
  updatePromotion(
    @Param('promotionId') promotionId: string,
    @Body() body: UpdatePromotionRequestDto,
  ): Promise<unknown> {
    return this.fees.updatePromotion(promotionId, body);
  }
}
