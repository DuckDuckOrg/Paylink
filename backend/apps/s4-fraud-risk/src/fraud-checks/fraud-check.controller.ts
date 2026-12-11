import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { FraudCheckService } from './fraud-check.service';
import { CreateLimitRuleRequestDto, LimitRulesQueryDto } from './dto/limit-rules.dto';

@Controller('admin/limit-rules')
export class FraudCheckController {
  constructor(private readonly fraud: FraudCheckService) {}

  @Get()
  listLimitRules(@Query() query: LimitRulesQueryDto): Promise<unknown> {
    return this.fraud.listLimitRules(query);
  }

  @Post()
  createLimitRule(@Body() body: CreateLimitRuleRequestDto): Promise<unknown> {
    return this.fraud.createLimitRule(body);
  }
}
