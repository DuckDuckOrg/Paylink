import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { FeeFormulaType, FeeRule } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentTransaction } from '../../payments/unit-of-work.port';
import { clientFor } from '../../payments/repositories/prisma-unit-of-work';

/** A server-assigned fee-rule version as the service supplies it. */
export interface NewFeeRule {
  billerId: string;
  version: number;
  formulaType: FeeFormulaType;
  flatAmountEgp?: string | null;
  rateBps?: number | null;
  minFeeEgp?: string | null;
  maxFeeEgp?: string | null;
  tierThresholdEgp?: string | null;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
  createdByStaffId: string;
}

/** One keyset page request; the service owns cursor encoding. */
export interface FeeRulePageQuery {
  billerId?: string;
  effectiveAt?: Date;
  after?: { effectiveFrom: Date; version: number; feeRuleId: string };
  /** Fetch limit + 1 to learn whether another page exists. */
  take: number;
}

/** The unique `(billerId, version)` race, translated out of Prisma. */
export class FeeRuleVersionConflictError extends Error {
  constructor() {
    super('fee rule version already exists');
    this.name = 'FeeRuleVersionConflictError';
  }
}

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** Fee rules are versioned per biller; the effective one is chosen by date. */
export abstract class FeeRuleRepository {
  abstract save(rule: FeeRule): Promise<FeeRule>;
  abstract findById(feeRuleId: string): Promise<FeeRule | null>;
  abstract findEffective(billerId: string, date: Date): Promise<FeeRule | null>;
  abstract findByBiller(billerId: string): Promise<FeeRule[]>;
  abstract findMany(args?: Prisma.FeeRuleFindManyArgs): Promise<FeeRule[]>;
  abstract findMaxVersion(billerId: string, transaction?: PaymentTransaction): Promise<number>;
  abstract findPage(query: FeeRulePageQuery): Promise<FeeRule[]>;
  abstract create(data: NewFeeRule, transaction?: PaymentTransaction): Promise<FeeRule>;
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

  async findMaxVersion(billerId: string, transaction?: PaymentTransaction): Promise<number> {
    const latest = await clientFor(this.prisma, transaction).feeRule.findFirst({
      where: { billerId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    return latest?.version ?? 0;
  }

  findPage(query: FeeRulePageQuery): Promise<FeeRule[]> {
    const where: Prisma.FeeRuleWhereInput = {};
    if (query.billerId) {
      where.billerId = query.billerId;
    }
    if (query.effectiveAt) {
      where.effectiveFrom = { lte: query.effectiveAt };
      where.OR = [{ effectiveTo: null }, { effectiveTo: { gt: query.effectiveAt } }];
    }
    if (query.after) {
      const { effectiveFrom, version, feeRuleId } = query.after;
      where.AND = [
        {
          OR: [
            { effectiveFrom: { lt: effectiveFrom } },
            { effectiveFrom, version: { lt: version } },
            { effectiveFrom, version, feeRuleId: { lt: feeRuleId } },
          ],
        },
      ];
    }

    return this.prisma.feeRule.findMany({
      where,
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }, { feeRuleId: 'desc' }],
      take: query.take,
    });
  }

  async create(data: NewFeeRule, transaction?: PaymentTransaction): Promise<FeeRule> {
    try {
      return await clientFor(this.prisma, transaction).feeRule.create({
        data: { ...data, effectiveTo: data.effectiveTo ?? null },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new FeeRuleVersionConflictError();
      }
      throw error;
    }
  }
}
