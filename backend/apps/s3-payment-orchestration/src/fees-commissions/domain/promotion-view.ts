import type { Promotion } from '@prisma/client';

/** Wire shape from OpenAPI `Promotion`; money and dates are strings. */
export interface PromotionView {
  promotionId: string;
  billerId: string;
  name: string;
  startsAt: string;
  endsAt: string;
  feeOverrideEgp: string | null;
  status: Promotion['status'];
  createdByStaffId: string;
}

export interface PromotionPage {
  items: PromotionView[];
  nextCursor: string | null;
}

/** Prisma Decimal or a test string to the exact two-place wire form. */
const moneyText = (value: unknown): string => {
  const text = String(value);
  const negative = text.startsWith('-');
  const unsigned = negative ? text.slice(1) : text;
  const [whole = '0', fraction = ''] = unsigned.split('.');
  return `${negative ? '-' : ''}${whole}.${fraction.padEnd(2, '0').slice(0, 2)}`;
};

export function toPromotionView(promotion: Promotion): PromotionView {
  return {
    promotionId: promotion.promotionId,
    billerId: promotion.billerId,
    name: promotion.name,
    startsAt: promotion.startsAt.toISOString(),
    endsAt: promotion.endsAt.toISOString(),
    feeOverrideEgp: promotion.feeOverrideEgp === null ? null : moneyText(promotion.feeOverrideEgp),
    status: promotion.status,
    createdByStaffId: promotion.createdByStaffId,
  };
}
