import { Injectable } from '@nestjs/common';
import type { LimitRule, Prisma, VerificationTier } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class LimitRuleRepository {
  abstract save(rule: LimitRule): Promise<LimitRule>;
  abstract findEffective(tier: VerificationTier, date: Date): Promise<LimitRule | null>;
  abstract findByTier(tier: VerificationTier): Promise<LimitRule[]>;
  abstract findById(id: string): Promise<LimitRule | null>;
  abstract findMany(args?: Prisma.LimitRuleFindManyArgs): Promise<LimitRule[]>;
  abstract create(data: Prisma.LimitRuleCreateInput): Promise<LimitRule>;
}

@Injectable()
export class PrismaLimitRuleRepository extends LimitRuleRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(rule: LimitRule): Promise<LimitRule> {
    const { limitRuleId, ...data } = rule;
    return this.prisma.limitRule.upsert({
      where: { limitRuleId },
      update: data,
      create: rule,
    });
  }

  findEffective(tier: VerificationTier, date: Date): Promise<LimitRule | null> {
    return this.prisma.limitRule.findFirst({
      where: {
        verificationTier: tier,
        effectiveFrom: { lte: date },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: date } }],
      },
      orderBy: { version: 'desc' },
    });
  }

  findByTier(tier: VerificationTier): Promise<LimitRule[]> {
    return this.prisma.limitRule.findMany({
      where: { verificationTier: tier },
      orderBy: { version: 'desc' },
    });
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
