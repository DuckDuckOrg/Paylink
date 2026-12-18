import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { PromotionStatus } from '@prisma/client';

export interface PromotionInput {
  promotionId: string;
  status: PromotionStatus;
  startsAt: Date;
  endsAt: Date;
  feeOverrideEgp: { toString(): string } | string | null;
}

@Injectable()
export class PromotionPolicy {
  resolve(
    promotion: PromotionInput | null | undefined,
    now: Date,
  ): { promotionId: string; feeOverrideEgp: string } | null {
    if (!promotion || promotion.status !== 'ACTIVE') {
      return null;
    }
    if (now < promotion.startsAt || now > promotion.endsAt) {
      return null;
    }
    return {
      promotionId: promotion.promotionId,
      feeOverrideEgp: Money.from(promotion.feeOverrideEgp?.toString() ?? '0.00').amount,
    };
  }
}
