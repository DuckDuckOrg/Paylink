import { PaginationQueryDto } from '@paylink/platform';
import { IsIn, IsISO8601, IsOptional, Matches } from 'class-validator';
import { MONEY_EGP, VERIFICATION_TIERS } from '@paylink/platform';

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
