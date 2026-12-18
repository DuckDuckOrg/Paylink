import { Money } from '@paylink/platform';
import type { FeeRule } from '@prisma/client';

export interface FeeCalculation {
  fee: Money;
  effectiveRule: FeeRule;
  promotionId: string | null;
}
