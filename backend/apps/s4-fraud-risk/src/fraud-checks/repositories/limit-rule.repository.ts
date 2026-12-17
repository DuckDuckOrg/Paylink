import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LimitRule, VerificationTier } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { FraudTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './fraud-unit-of-work';
import type { LimitRuleCursorPosition } from '../domain/limit-rule-cursor';

/** A server-assigned limit rule version as the service supplies it. */
export interface NewLimitRule {
  verificationTier: VerificationTier;
  version: number;
  minPaymentEgp: string;
  maxPaymentEgp: string;
  singlePaymentCapEgp: string;
  dailyAllowanceEgp: string;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
  createdByStaffId: string;
}

/** One keyset page request; the service owns cursor encoding. */
export interface LimitRulePageQuery {
  verificationTier?: VerificationTier;
  effectiveAt?: Date;
  after?: LimitRuleCursorPosition;
  /** Fetch limit + 1 to learn whether another page exists. */
  take: number;
}

/** The unique `(verificationTier, version)` race, translated out of Prisma. */
export class LimitRuleVersionConflictError extends Error {
  constructor() {
    super('limit rule version already exists');
    this.name = 'LimitRuleVersionConflictError';
  }
}

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class LimitRuleRepository {
  abstract save(rule: LimitRule, transaction?: FraudTransaction): Promise<LimitRule>;
  abstract findEffective(
    tier: VerificationTier,
    date: Date,
    transaction?: FraudTransaction,
  ): Promise<LimitRule | null>;
  abstract findByTier(tier: VerificationTier): Promise<LimitRule[]>;
  abstract findById(id: string): Promise<LimitRule | null>;
  abstract findMany(args?: Prisma.LimitRuleFindManyArgs): Promise<LimitRule[]>;
  abstract findMaxVersion(tier: VerificationTier, transaction?: FraudTransaction): Promise<number>;
  abstract findPage(query: LimitRulePageQuery): Promise<LimitRule[]>;
  abstract create(data: NewLimitRule, transaction?: FraudTransaction): Promise<LimitRule>;
}

@Injectable()
export class PrismaLimitRuleRepository extends LimitRuleRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(rule: LimitRule, transaction?: FraudTransaction): Promise<LimitRule> {
    const { limitRuleId, ...data } = rule;
    return clientFor(this.prisma, transaction).limitRule.upsert({
      where: { limitRuleId },
      update: data,
      create: rule,
    });
  }

  findEffective(
    tier: VerificationTier,
    date: Date,
    transaction?: FraudTransaction,
  ): Promise<LimitRule | null> {
    return clientFor(this.prisma, transaction).limitRule.findFirst({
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

  async findMaxVersion(tier: VerificationTier, transaction?: FraudTransaction): Promise<number> {
    const latest = await clientFor(this.prisma, transaction).limitRule.findFirst({
      where: { verificationTier: tier },
      orderBy: { version: 'desc' },
      select: { version: true },
    });

    return latest?.version ?? 0;
  }

  findPage(query: LimitRulePageQuery): Promise<LimitRule[]> {
    const where: Prisma.LimitRuleWhereInput = {};
    if (query.verificationTier) {
      where.verificationTier = query.verificationTier;
    }
    if (query.effectiveAt) {
      where.effectiveFrom = { lte: query.effectiveAt };
      where.OR = [{ effectiveTo: null }, { effectiveTo: { gt: query.effectiveAt } }];
    }
    if (query.after) {
      const { effectiveFrom, version, limitRuleId } = query.after;
      where.AND = [
        {
          OR: [
            { effectiveFrom: { lt: effectiveFrom } },
            { effectiveFrom, version: { lt: version } },
            { effectiveFrom, version, limitRuleId: { lt: limitRuleId } },
          ],
        },
      ];
    }

    return this.prisma.limitRule.findMany({
      where,
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }, { limitRuleId: 'desc' }],
      take: query.take,
    });
  }

  async create(data: NewLimitRule, transaction?: FraudTransaction): Promise<LimitRule> {
    try {
      return await clientFor(this.prisma, transaction).limitRule.create({
        data: { ...data, effectiveTo: data.effectiveTo ?? null },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new LimitRuleVersionConflictError();
      }
      throw error;
    }
  }
}
