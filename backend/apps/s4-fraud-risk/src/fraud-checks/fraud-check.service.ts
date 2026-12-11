import { Injectable, NotImplementedException } from '@nestjs/common';
import { LimitRuleRepository } from './repositories/limit-rule.repository';
import type { CreateLimitRuleRequestDto, LimitRulesQueryDto } from './dto/limit-rules.dto';

@Injectable()
export class FraudCheckService {
  constructor(protected readonly repository: LimitRuleRepository) {}

  async listLimitRules(_query: LimitRulesQueryDto): Promise<never> {
    throw new NotImplementedException('limit-rules.list');
  }

  async createLimitRule(_request: CreateLimitRuleRequestDto): Promise<never> {
    throw new NotImplementedException('limit-rules.create');
  }
}
