import { Injectable } from '@nestjs/common';
import type { FeeRule, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Fee rules are versioned per biller; the effective one is chosen by date. */
export abstract class FeeRuleRepository {
  abstract save(rule: FeeRule): Promise<FeeRule>;
  abstract findById(feeRuleId: string): Promise<FeeRule | null>;
  abstract findEffective(billerId: string, date: Date): Promise<FeeRule | null>;
  abstract findByBiller(billerId: string): Promise<FeeRule[]>;
  abstract findMany(args?: Prisma.FeeRuleFindManyArgs): Promise<FeeRule[]>;
  abstract create(data: Prisma.FeeRuleCreateInput): Promise<FeeRule>;
}

@Injectable()
export class PrismaFeeRuleRepository extends FeeRuleRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(rule: FeeRule): Promise<FeeRule> {
    const { feeRuleId, ...data } = rule;
    return this.prisma.feeRule.upsert({
      where: { feeRuleId },
      update: data,
      create: rule,
    });
  }

  findById(feeRuleId: string): Promise<FeeRule | null> {
    return this.prisma.feeRule.findUnique({ where: { feeRuleId } });
  }

  findEffective(billerId: string, date: Date): Promise<FeeRule | null> {
    return this.prisma.feeRule.findFirst({
      where: {
        billerId,
        effectiveFrom: { lte: date },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: date } }],
      },
      orderBy: { version: 'desc' },
    });
  }

  findByBiller(billerId: string): Promise<FeeRule[]> {
    return this.prisma.feeRule.findMany({
      where: { billerId },
      orderBy: { version: 'desc' },
    });
  }

  findMany(args?: Prisma.FeeRuleFindManyArgs): Promise<FeeRule[]> {
    return this.prisma.feeRule.findMany(args);
  }

  create(data: Prisma.FeeRuleCreateInput): Promise<FeeRule> {
    return this.prisma.feeRule.create({ data });
  }
}
