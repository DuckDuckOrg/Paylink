import type { LimitRule } from '@prisma/client';

export type { LimitRule, VerificationTier } from '@prisma/client';

/** Wire shape from OpenAPI `LimitRule`; money and dates are strings. */
export interface LimitRuleView {
  limitRuleId: string;
  verificationTier: LimitRule['verificationTier'];
  version: number;
  minPaymentEgp: string;
  maxPaymentEgp: string;
  singlePaymentCapEgp: string;
  dailyAllowanceEgp: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdByStaffId: string;
}

export interface LimitRulePage {
  items: LimitRuleView[];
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

export function toLimitRuleView(rule: LimitRule): LimitRuleView {
  return {
    limitRuleId: rule.limitRuleId,
    verificationTier: rule.verificationTier,
    version: rule.version,
    minPaymentEgp: moneyText(rule.minPaymentEgp),
    maxPaymentEgp: moneyText(rule.maxPaymentEgp),
    singlePaymentCapEgp: moneyText(rule.singlePaymentCapEgp),
    dailyAllowanceEgp: moneyText(rule.dailyAllowanceEgp),
    effectiveFrom: rule.effectiveFrom.toISOString(),
    effectiveTo: rule.effectiveTo ? rule.effectiveTo.toISOString() : null,
    createdByStaffId: rule.createdByStaffId,
  };
}
