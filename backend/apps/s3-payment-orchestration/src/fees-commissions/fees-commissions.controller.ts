import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { FeesCommissionsService, type FeeAdminActor } from './fees-commissions.service';
import { RequireStepUp } from '../step-up/require-step-up.decorator';
import {
  CreateFeeRuleRequestDto,
  CreatePromotionRequestDto,
  FeeRulesQueryDto,
  PromotionsQueryDto,
  UpdatePromotionRequestDto,
  parseIdempotencyKey,
} from './dto/fees-commissions.dto';

const header = (value: string | string[] | undefined): string | undefined =>
  (Array.isArray(value) ? value[0] : value) || undefined;

const actorFromHeaders = (
  headers: Record<string, string | string[] | undefined>,
): FeeAdminActor => ({
  actorId: header(headers['x-actor-id']),
  actorType: header(headers['x-actor-type']),
});

@Controller('admin')
export class FeesCommissionsController {
  constructor(private readonly fees: FeesCommissionsService) {}

  @Get('fee-rules')
  listFeeRules(@Query() query: FeeRulesQueryDto): Promise<unknown> {
    return this.fees.listFeeRules(query);
  }

  @Post('fee-rules')
  @RequireStepUp('FEE_RULE_CREATE')
  createFeeRule(
    @Body() body: CreateFeeRuleRequestDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.fees.createFeeRule(
      body,
      actorFromHeaders(headers),
      parseIdempotencyKey(header(headers['idempotency-key'])),
    );
  }

  @Get('promotions')
  listPromotions(@Query() query: PromotionsQueryDto): Promise<unknown> {
    return this.fees.listPromotions(query);
  }

  @Post('promotions')
  @RequireStepUp('PROMOTION_CREATE')
  createPromotion(
    @Body() body: CreatePromotionRequestDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.fees.createPromotion(
      body,
      actorFromHeaders(headers),
      parseIdempotencyKey(header(headers['idempotency-key'])),
    );
  }

  @Patch('promotions/:promotionId')
  @RequireStepUp('PROMOTION_UPDATE')
  updatePromotion(
    @Param('promotionId') promotionId: string,
    @Body() body: UpdatePromotionRequestDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.fees.updatePromotion(promotionId, body, actorFromHeaders(headers));
  }
}
