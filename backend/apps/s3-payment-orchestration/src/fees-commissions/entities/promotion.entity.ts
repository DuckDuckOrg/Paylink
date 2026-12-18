import type { Promotion, PromotionStatus } from '@prisma/client';

export type { Promotion } from '@prisma/client';

export interface PromotionView {
  promotionId: string;
  billerId: string;
  name: string;
  startsAt: string;
  endsAt: string;
  feeOverrideEgp: string;
  status: PromotionStatus;
  createdByStaffId: string;
}

export function toPromotionView(promotion: Promotion): PromotionView {
  return {
    promotionId: promotion.promotionId,
    billerId: promotion.billerId,
    name: promotion.name,
    startsAt: promotion.startsAt.toISOString(),
    endsAt: promotion.endsAt.toISOString(),
    feeOverrideEgp: promotion.feeOverrideEgp?.toString() ?? '0.00',
    status: promotion.status,
    createdByStaffId: promotion.createdByStaffId,
  };
}
