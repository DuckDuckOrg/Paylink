import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { FeeRule } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { FeesTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './fees-unit-of-work';

export interface FeeRulePageQuery {
  billerId?: string;
  effectiveAt?: Date;
  after?: { effectiveFrom: Date; version: number; feeRuleId: string };
  take: number;
}

/** The unique `(billerId, version)` key lost a race; the caller re-reads and retries. */
export class FeeRuleVersionConflictError extends Error {
  constructor() {
    super('Fee rule version is already used.');
    this.name = 'FeeRuleVersionConflictError';
  }
}

/** Fee rules are versioned per biller; the effective one is chosen by date. */
export abstract class FeeRuleRepository {
  abstract save(rule: FeeRule, transaction?: FeesTransaction): Promise<FeeRule>;
  abstract findById(feeRuleId: string, transaction?: FeesTransaction): Promise<FeeRule | null>;
  abstract findEffective(billerId: string, date: Date): Promise<FeeRule | null>;
  abstract findByBiller(billerId: string): Promise<FeeRule[]>;
  abstract findPage(query: FeeRulePageQuery): Promise<FeeRule[]>;
  abstract findMaxVersion(billerId: string, transaction?: FeesTransaction): Promise<number>;
  abstract findMany(args?: Prisma.FeeRuleFindManyArgs): Promise<FeeRule[]>;
  abstract create(data: Prisma.FeeRuleCreateInput, transaction?: FeesTransaction): Promise<FeeRule>;
}

@Injectable()
export class PrismaFeeRuleRepository extends FeeRuleRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(rule: FeeRule, transaction?: FeesTransaction): Promise<FeeRule> {
    const { feeRuleId, ...data } = rule;
    return clientFor(this.prisma, transaction).feeRule.upsert({
      where: { feeRuleId },
      update: data,
      create: rule,
    });
  }

  findById(feeRuleId: string, transaction?: FeesTransaction): Promise<FeeRule | null> {
    return clientFor(this.prisma, transaction).feeRule.findUnique({ where: { feeRuleId } });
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

  findPage({ billerId, effectiveAt, after, take }: FeeRulePageQuery): Promise<FeeRule[]> {
    const where: Prisma.FeeRuleWhereInput = {
      ...(billerId ? { billerId } : {}),
      ...(effectiveAt ? { effectiveFrom: { lte: effectiveAt } } : {}),
      ...(after
        ? {
            OR: [
              { effectiveFrom: { lt: after.effectiveFrom } },
              { effectiveFrom: after.effectiveFrom, version: { lt: after.version } },
              {
                effectiveFrom: after.effectiveFrom,
                version: after.version,
                feeRuleId: { lt: after.feeRuleId },
              },
            ],
          }
        : {}),
    };
    return this.prisma.feeRule.findMany({
      where,
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }, { feeRuleId: 'desc' }],
      take,
    });
  }

  async findMaxVersion(billerId: string, transaction?: FeesTransaction): Promise<number> {
    const row = await clientFor(this.prisma, transaction).feeRule.findFirst({
      where: { billerId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    return row?.version ?? 0;
  }

  findMany(args?: Prisma.FeeRuleFindManyArgs): Promise<FeeRule[]> {
    return this.prisma.feeRule.findMany(args);
  }

  async create(data: Prisma.FeeRuleCreateInput, transaction?: FeesTransaction): Promise<FeeRule> {
    try {
      return await clientFor(this.prisma, transaction).feeRule.create({ data });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new FeeRuleVersionConflictError();
      }
      throw error;
    }
  }
}
