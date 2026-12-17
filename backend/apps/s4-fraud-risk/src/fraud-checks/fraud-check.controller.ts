import { Body, Controller, Get, Headers, Post, Query } from '@nestjs/common';
import { FraudCheckService } from './fraud-check.service';
import {
  CreateLimitRuleRequestDto,
  LimitRulesQueryDto,
  parseIdempotencyKey,
} from './dto/limit-rules.dto';
import type { LimitRulePage, LimitRuleView } from './entities/limit-rule.entity';
import { RequireStepUp } from '../step-up/require-step-up.decorator';

@Controller('admin/limit-rules')
export class FraudCheckController {
  constructor(private readonly fraud: FraudCheckService) {}

  @Get()
  listLimitRules(@Query() query: LimitRulesQueryDto): Promise<LimitRulePage> {
    return this.fraud.listLimitRules(query);
  }

  @Post()
  @RequireStepUp('LIMIT_RULE_CREATE')
  createLimitRule(
    @Body() body: CreateLimitRuleRequestDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<LimitRuleView> {
    return this.fraud.createLimitRule(body, parseIdempotencyKey(idempotencyKey));
  }
}
