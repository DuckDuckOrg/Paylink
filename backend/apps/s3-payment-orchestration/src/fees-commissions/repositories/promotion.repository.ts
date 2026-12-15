import { Injectable } from '@nestjs/common';
import type { Promotion, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** A promotion is active only inside its window and while its status says so. */
export abstract class PromotionRepository {
  abstract save(promotion: Promotion): Promise<Promotion>;
  abstract findById(promotionId: string): Promise<Promotion | null>;
  abstract findActive(billerId: string, date: Date): Promise<Promotion | null>;
  abstract findByBiller(billerId: string): Promise<Promotion[]>;
  abstract findMany(args?: Prisma.PromotionFindManyArgs): Promise<Promotion[]>;
  abstract create(data: Prisma.PromotionCreateInput): Promise<Promotion>;
}

@Injectable()
export class PrismaPromotionRepository extends PromotionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(promotion: Promotion): Promise<Promotion> {
    const { promotionId, ...data } = promotion;
    return this.prisma.promotion.upsert({
      where: { promotionId },
      update: data,
      create: promotion,
    });
  }

  findById(promotionId: string): Promise<Promotion | null> {
    return this.prisma.promotion.findUnique({ where: { promotionId } });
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

  create(data: Prisma.PromotionCreateInput): Promise<Promotion> {
    return this.prisma.promotion.create({ data });
  }
}
