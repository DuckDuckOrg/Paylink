import { Injectable } from '@nestjs/common';
import { PromotionRepository } from './repositories/promotion.repository';
import type { Promotion } from '@prisma/client';

/** A promotion is active only inside its inclusive window and while ACTIVE. */
@Injectable()
export class PromotionPolicy {
  constructor(private readonly promotions: PromotionRepository) {}

  activePromotion(billerId: string, date: Date): Promise<Promotion | null> {
    return this.promotions.findActive(billerId, date);
  }

  isActive(promotion: Promotion, date: Date): boolean {
    return (
      promotion.status === 'ACTIVE' &&
      promotion.startsAt.getTime() <= date.getTime() &&
      promotion.endsAt.getTime() >= date.getTime()
    );
  }
}
