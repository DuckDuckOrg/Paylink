import { BadRequestException } from '@nestjs/common';
import { PaginationQueryDto } from '@paylink/platform';
import {
  IsIn,
  IsISO8601,
  IsOptional,
  Matches,
  Validate,
  type ValidationArguments,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { MONEY_EGP, Money, VERIFICATION_TIERS } from '@paylink/platform';

const MIN_PAYMENT = Money.from('5.00');
const MAX_PAYMENT = Money.from('10000.00');
const IDEMPOTENCY_KEY = /^[\x21-\x7E]{8,128}$/;

@ValidatorConstraint({ name: 'limitRuleBounds', async: false })
class LimitRuleBoundsConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const rule = args.object as CreateLimitRuleRequestDto;
    const amounts = [
      rule.minPaymentEgp,
      rule.maxPaymentEgp,
      rule.singlePaymentCapEgp,
      rule.dailyAllowanceEgp,
    ];
    // Format errors are reported by @Matches; only compare parseable values.
    if (!amounts.every((amount) => typeof amount === 'string' && MONEY_EGP.test(amount))) {
      return true;
    }

    try {
      const min = Money.from(rule.minPaymentEgp);
      const max = Money.from(rule.maxPaymentEgp);
      const cap = Money.from(rule.singlePaymentCapEgp);
      const daily = Money.from(rule.dailyAllowanceEgp);

      const atLeastMin = min.equals(MIN_PAYMENT) || min.subtract(MIN_PAYMENT).isPositive();
      const atMostMax = !max.subtract(MAX_PAYMENT).isPositive();
      const minWithinMax = !min.subtract(max).isPositive();
      const capWithinMax = !cap.subtract(max).isPositive();
      if (!atLeastMin || !atMostMax || !minWithinMax || !capWithinMax || !daily.isPositive()) {
        return false;
      }

      const from = Date.parse(rule.effectiveFrom);
      const to = rule.effectiveTo ? Date.parse(rule.effectiveTo) : undefined;
      if (Number.isFinite(from) && to !== undefined && Number.isFinite(to) && to <= from) {
        return false;
      }
    } catch {
      // A malformed amount stays a @Matches error.
      return true;
    }

    return true;
  }

  defaultMessage(): string {
    return 'Limit rule violates the payment bounds or the effective window.';
  }
}

export class LimitRulesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(VERIFICATION_TIERS)
  verificationTier?: (typeof VERIFICATION_TIERS)[number];

  @IsOptional()
  @IsISO8601()
  effectiveAt?: string;
}

export class CreateLimitRuleRequestDto {
  @IsIn(VERIFICATION_TIERS)
  verificationTier!: (typeof VERIFICATION_TIERS)[number];

  @Matches(MONEY_EGP)
  minPaymentEgp!: string;

  @Matches(MONEY_EGP)
  @Validate(LimitRuleBoundsConstraint)
  maxPaymentEgp!: string;

  @Matches(MONEY_EGP)
  singlePaymentCapEgp!: string;

  @Matches(MONEY_EGP)
  dailyAllowanceEgp!: string;

  @IsISO8601()
  effectiveFrom!: string;

  @IsOptional()
  @IsISO8601()
  effectiveTo?: string | null;
}

/** `Idempotency-Key` is optional but, when present, 8-128 visible ASCII. */
export function parseIdempotencyKey(value: string | undefined): string | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }
  if (!IDEMPOTENCY_KEY.test(value)) {
    throw new BadRequestException('Idempotency-Key must be 8-128 visible ASCII characters.');
  }

  return value;
}
