import { Injectable } from '@nestjs/common';
import type { Promotion, Prisma, PromotionStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { FeesTransaction } from '../ports/unit-of-work.port';
import { clientFor } from './fees-unit-of-work';

export interface PromotionPageQuery {
  billerId?: string;
  status?: PromotionStatus;
  after?: { startsAt: Date; promotionId: string };
  take: number;
}

export interface PromotionUpdateData {
  status?: PromotionStatus;
  startsAt?: Date;
  endsAt?: Date;
  feeOverrideEgp?: string;
}

/** A promotion is active only inside its window and while its status says so. */
export abstract class PromotionRepository {
  abstract save(promotion: Promotion, transaction?: FeesTransaction): Promise<Promotion>;
  abstract findById(promotionId: string, transaction?: FeesTransaction): Promise<Promotion | null>;
  abstract findActive(billerId: string, date: Date): Promise<Promotion | null>;
  abstract findByBiller(billerId: string): Promise<Promotion[]>;
  abstract findPage(query: PromotionPageQuery): Promise<Promotion[]>;
  abstract findMany(args?: Prisma.PromotionFindManyArgs): Promise<Promotion[]>;
  abstract create(
    data: Prisma.PromotionCreateInput,
    transaction?: FeesTransaction,
  ): Promise<Promotion>;
  abstract update(
    promotionId: string,
    data: PromotionUpdateData,
    transaction?: FeesTransaction,
  ): Promise<Promotion>;
}

@Injectable()
export class PrismaPromotionRepository extends PromotionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(promotion: Promotion, transaction?: FeesTransaction): Promise<Promotion> {
    const { promotionId, ...data } = promotion;
    return clientFor(this.prisma, transaction).promotion.upsert({
      where: { promotionId },
      update: data,
      create: promotion,
    });
  }

  findById(promotionId: string, transaction?: FeesTransaction): Promise<Promotion | null> {
    return clientFor(this.prisma, transaction).promotion.findUnique({ where: { promotionId } });
  }

  findActive(billerId: string, date: Date): Promise<Promotion | null> {
    return this.prisma.promotion.findFirst({
      where: {
        billerId,
        status: 'ACTIVE',
        startsAt: { lte: date },
        endsAt: { gte: date },
      },
      orderBy: { startsAt: 'desc' },
    });
  }

  findByBiller(billerId: string): Promise<Promotion[]> {
    return this.prisma.promotion.findMany({
      where: { billerId },
      orderBy: { startsAt: 'desc' },
    });
  }

  findPage({ billerId, status, after, take }: PromotionPageQuery): Promise<Promotion[]> {
    const where: Prisma.PromotionWhereInput = {
      ...(billerId ? { billerId } : {}),
      ...(status ? { status } : {}),
      ...(after
        ? {
            OR: [
              { startsAt: { lt: after.startsAt } },
              { startsAt: after.startsAt, promotionId: { lt: after.promotionId } },
            ],
          }
        : {}),
    };
    return this.prisma.promotion.findMany({
      where,
      orderBy: [{ startsAt: 'desc' }, { promotionId: 'desc' }],
      take,
    });
  }

  findMany(args?: Prisma.PromotionFindManyArgs): Promise<Promotion[]> {
    return this.prisma.promotion.findMany(args);
  }

  create(data: Prisma.PromotionCreateInput, transaction?: FeesTransaction): Promise<Promotion> {
    return clientFor(this.prisma, transaction).promotion.create({ data });
  }

  update(
    promotionId: string,
    data: PromotionUpdateData,
    transaction?: FeesTransaction,
  ): Promise<Promotion> {
    return clientFor(this.prisma, transaction).promotion.update({ where: { promotionId }, data });
  }
}
