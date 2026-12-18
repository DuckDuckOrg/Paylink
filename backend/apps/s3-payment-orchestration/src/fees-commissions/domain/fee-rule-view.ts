import type { FeeRule } from '@prisma/client';

/** Wire shape from OpenAPI `FeeRule`; money and dates are strings. */
export interface FeeRuleView {
  feeRuleId: string;
  billerId: string;
  version: number;
  formulaType: FeeRule['formulaType'];
  flatAmountEgp: string | null;
  rateBps: number | null;
  minFeeEgp: string | null;
  maxFeeEgp: string | null;
  tierThresholdEgp: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdByStaffId: string;
}

export interface FeeRulePage {
  items: FeeRuleView[];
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

export function toFeeRuleView(rule: FeeRule): FeeRuleView {
  return {
    feeRuleId: rule.feeRuleId,
    billerId: rule.billerId,
    version: rule.version,
    formulaType: rule.formulaType,
    flatAmountEgp: rule.flatAmountEgp === null ? null : moneyText(rule.flatAmountEgp),
    rateBps: rule.rateBps,
    minFeeEgp: rule.minFeeEgp === null ? null : moneyText(rule.minFeeEgp),
    maxFeeEgp: rule.maxFeeEgp === null ? null : moneyText(rule.maxFeeEgp),
    tierThresholdEgp: rule.tierThresholdEgp === null ? null : moneyText(rule.tierThresholdEgp),
    effectiveFrom: rule.effectiveFrom.toISOString(),
    effectiveTo: rule.effectiveTo ? rule.effectiveTo.toISOString() : null,
    createdByStaffId: rule.createdByStaffId,
  };
}
