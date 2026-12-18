import { UnprocessableEntityException } from '@nestjs/common';
import { Money } from '@paylink/platform';
import { createHash } from 'node:crypto';
import type { CreateFeeRuleRequestDto } from '../dto/fees-commissions.dto';

const FEE_FORMULA_FIELDS = {
  FLAT: ['flatAmountEgp'],
  PERCENT_WITH_FLOOR: ['rateBps'],
  // Below the threshold the tiered strategy charges the flat amount, above it
  // the percentage; all three fields are needed to price any bill.
  TIERED: ['flatAmountEgp', 'rateBps', 'tierThresholdEgp'],
  ZERO: [],
} as const;

type FormulaType = keyof typeof FEE_FORMULA_FIELDS;
/** Formula-specific fields; min/max are generic modifiers valid on any rule. */
const ALL_FEE_FIELDS = ['flatAmountEgp', 'rateBps', 'tierThresholdEgp'] as const;

const invalid = (message: string): UnprocessableEntityException =>
  new UnprocessableEntityException({ code: 'FEE_RULE_INVALID', message });

const isSet = (value: unknown): boolean => value !== undefined && value !== null;

/** A window must be positive and a rule must be priceable by its formula. */
export function validateFeeRule(request: CreateFeeRuleRequestDto): void {
  const effectiveFrom = new Date(request.effectiveFrom);
  if (request.effectiveTo && new Date(request.effectiveTo) <= effectiveFrom) {
    throw invalid('effectiveTo must be after effectiveFrom.');
  }

  const formulaType = request.formulaType as FormulaType;
  const required = FEE_FORMULA_FIELDS[formulaType];
  if (!required) {
    throw invalid(`Unknown formulaType ${request.formulaType}.`);
  }

  for (const field of required) {
    if (!isSet(request[field])) {
      throw invalid(`${formulaType} requires ${field}.`);
    }
  }
  for (const field of ALL_FEE_FIELDS) {
    if (!(required as readonly string[]).includes(field) && isSet(request[field])) {
      throw invalid(`${formulaType} must not carry ${field}.`);
    }
  }

  if (
    isSet(request.minFeeEgp) &&
    isSet(request.maxFeeEgp) &&
    Money.from(request.minFeeEgp as string)
      .subtract(Money.from(request.maxFeeEgp as string))
      .isPositive()
  ) {
    throw invalid('minFeeEgp must not exceed maxFeeEgp.');
  }
}

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  }
  return value;
};

/** SHA-256 over a canonical JSON body; binds an idempotency key to its payload. */
export function hashFeeRulePayload(request: CreateFeeRuleRequestDto): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(request)))
    .digest('hex');
}
