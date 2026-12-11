import { Injectable } from '@nestjs/common';
import type { LimitRule, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class LimitRuleRepository {
  abstract findById(id: string): Promise<LimitRule | null>;
  abstract findMany(args?: Prisma.LimitRuleFindManyArgs): Promise<LimitRule[]>;
  abstract create(data: Prisma.LimitRuleCreateInput): Promise<LimitRule>;
}

@Injectable()
export class PrismaLimitRuleRepository extends LimitRuleRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<LimitRule | null> {
    return this.prisma.limitRule.findUnique({ where: { limitRuleId: id } });
  }
  findMany(args?: Prisma.LimitRuleFindManyArgs): Promise<LimitRule[]> {
    return this.prisma.limitRule.findMany(args);
  }

  create(data: Prisma.LimitRuleCreateInput): Promise<LimitRule> {
    return this.prisma.limitRule.create({ data });
  }
}
