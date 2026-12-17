import { ForbiddenException, Injectable } from '@nestjs/common';
import { LimitConfigService } from './limit-config-service.service';
import type { CreateLimitRuleRequestDto, LimitRulesQueryDto } from './dto/limit-rules.dto';
import type { LimitRulePage, LimitRuleView } from './entities/limit-rule.entity';
import { ActorContextPort } from './ports/actor-context.port';

@Injectable()
export class FraudCheckService {
  constructor(
    private readonly limits: LimitConfigService,
    private readonly actors: ActorContextPort,
  ) {}

  listLimitRules(query: LimitRulesQueryDto): Promise<LimitRulePage> {
    return this.limits.list(query);
  }

  async createLimitRule(
    request: CreateLimitRuleRequestDto,
    idempotencyKey?: string,
  ): Promise<LimitRuleView> {
    const actor = await this.actors.current();
    if (actor.actorType !== 'STAFF') {
      throw new ForbiddenException('Only staff may create limit rules.');
    }

    return this.limits.createVersion(request, actor, idempotencyKey);
  }
}
