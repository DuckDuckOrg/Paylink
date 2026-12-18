import { Injectable } from '@nestjs/common';
import type { Promotion, PromotionStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentTransaction } from '../../payments/unit-of-work.port';
import { clientFor } from '../../payments/repositories/prisma-unit-of-work';

/** A promotion row as the service supplies it. */
export interface NewPromotion {
  billerId: string;
  name: string;
  startsAt: Date;
  endsAt: Date;
  feeOverrideEgp?: string | null;
  status: PromotionStatus;
  createdByStaffId: string;
}

/** One keyset page request; the service owns cursor encoding. */
export interface PromotionPageQuery {
  billerId?: string;
  status?: PromotionStatus;
  after?: { startsAt: Date; promotionId: string };
  /** Fetch limit + 1 to learn whether another page exists. */
  take: number;
}

/** A promotion is active only inside its window and while its status says so. */
export abstract class PromotionRepository {
  abstract save(promotion: Promotion, transaction?: PaymentTransaction): Promise<Promotion>;
  abstract findById(
    promotionId: string,
    transaction?: PaymentTransaction,
  ): Promise<Promotion | null>;
  abstract findActive(billerId: string, date: Date): Promise<Promotion | null>;
  abstract findByBiller(billerId: string): Promise<Promotion[]>;
  abstract findMany(args?: Prisma.PromotionFindManyArgs): Promise<Promotion[]>;
  abstract findPage(query: PromotionPageQuery): Promise<Promotion[]>;
  abstract create(data: NewPromotion, transaction?: PaymentTransaction): Promise<Promotion>;
  abstract update(
    promotionId: string,
    data: Prisma.PromotionUpdateInput,
    transaction?: PaymentTransaction,
  ): Promise<Promotion>;
}

@Injectable()
export class PrismaPromotionRepository extends PromotionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(promotion: Promotion, transaction?: PaymentTransaction): Promise<Promotion> {
    const { promotionId, ...data } = promotion;
    return clientFor(this.prisma, transaction).promotion.upsert({
      where: { promotionId },
      update: data,
      create: promotion,
    });
  }

  findById(promotionId: string, transaction?: PaymentTransaction): Promise<Promotion | null> {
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

  findMany(args?: Prisma.PromotionFindManyArgs): Promise<Promotion[]> {
    return this.prisma.promotion.findMany(args);
  }

  findPage(query: PromotionPageQuery): Promise<Promotion[]> {
    const where: Prisma.PromotionWhereInput = {};
    if (query.billerId) {
      where.billerId = query.billerId;
    }
    if (query.status) {
      where.status = query.status;
    }
    if (query.after) {
      const { startsAt, promotionId } = query.after;
      where.AND = [
        {
          OR: [{ startsAt: { lt: startsAt } }, { startsAt, promotionId: { lt: promotionId } }],
        },
      ];
    }

    return this.prisma.promotion.findMany({
      where,
      orderBy: [{ startsAt: 'desc' }, { promotionId: 'desc' }],
      take: query.take,
    });
  }

  create(data: NewPromotion, transaction?: PaymentTransaction): Promise<Promotion> {
    return clientFor(this.prisma, transaction).promotion.create({
      data: { ...data, feeOverrideEgp: data.feeOverrideEgp ?? null },
    });
  }

  update(
    promotionId: string,
    data: Prisma.PromotionUpdateInput,
    transaction?: PaymentTransaction,
  ): Promise<Promotion> {
    return clientFor(this.prisma, transaction).promotion.update({
      where: { promotionId },
      data,
    });
  }
}
