import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { FeesCommissionsService } from './fees-commissions.service';
import { RequireStepUp } from '../step-up/require-step-up.decorator';
import {
  CreateFeeRuleRequestDto,
  CreatePromotionRequestDto,
  FeeRulesQueryDto,
  PromotionsQueryDto,
  UpdatePromotionRequestDto,
} from './dto/fees-commissions.dto';
import type { FeeRulePage, FeeRuleView } from './domain/fee-rule-view';
import type { PromotionPage, PromotionView } from './domain/promotion-view';

@Controller('admin')
export class FeesCommissionsController {
  constructor(private readonly fees: FeesCommissionsService) {}

  @Get('fee-rules')
  listFeeRules(@Query() query: FeeRulesQueryDto): Promise<FeeRulePage> {
    return this.fees.listFeeRules(query);
  }

  @Post('fee-rules')
  @RequireStepUp('FEE_RULE_CREATE')
  createFeeRule(
    @Body() body: CreateFeeRuleRequestDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<FeeRuleView> {
    return this.fees.createFeeRule(body, idempotencyKey);
  }

  @Get('promotions')
  listPromotions(@Query() query: PromotionsQueryDto): Promise<PromotionPage> {
    return this.fees.listPromotions(query);
  }

  @Post('promotions')
  @RequireStepUp('PROMOTION_CREATE')
  createPromotion(
    @Body() body: CreatePromotionRequestDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<PromotionView> {
    return this.fees.createPromotion(body, idempotencyKey);
  }

  @Patch('promotions/:promotionId')
  @RequireStepUp('PROMOTION_UPDATE')
  updatePromotion(
    @Param('promotionId', new ParseUUIDPipe()) promotionId: string,
    @Body() body: UpdatePromotionRequestDto,
  ): Promise<PromotionView> {
    return this.fees.updatePromotion(promotionId, body);
  }
}
