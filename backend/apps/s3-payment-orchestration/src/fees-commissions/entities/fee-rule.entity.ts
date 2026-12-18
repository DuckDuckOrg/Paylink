import type { FeeFormulaType, FeeRule } from '@prisma/client';

export type { FeeRule } from '@prisma/client';

export interface FeeRuleView {
  feeRuleId: string;
  billerId: string;
  version: number;
  formulaType: FeeFormulaType;
  flatAmountEgp: string | null;
  rateBps: number | null;
  minFeeEgp: string | null;
  maxFeeEgp: string | null;
  tierThresholdEgp: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdByStaffId: string;
}

export function toFeeRuleView(rule: FeeRule): FeeRuleView {
  return {
    feeRuleId: rule.feeRuleId,
    billerId: rule.billerId,
    version: rule.version,
    formulaType: rule.formulaType,
    flatAmountEgp: rule.flatAmountEgp?.toString() ?? null,
    rateBps: rule.rateBps ?? null,
    minFeeEgp: rule.minFeeEgp?.toString() ?? null,
    maxFeeEgp: rule.maxFeeEgp?.toString() ?? null,
    tierThresholdEgp: rule.tierThresholdEgp?.toString() ?? null,
    effectiveFrom: rule.effectiveFrom.toISOString(),
    effectiveTo: rule.effectiveTo?.toISOString() ?? null,
    createdByStaffId: rule.createdByStaffId,
  };
}
