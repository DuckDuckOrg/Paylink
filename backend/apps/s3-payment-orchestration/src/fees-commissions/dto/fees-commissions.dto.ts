import { BadRequestException } from '@nestjs/common';
import { MONEY_EGP, PaginationQueryDto } from '@paylink/platform';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

const IDEMPOTENCY_KEY = /^[\x21-\x7E]{8,128}$/;

/** `Idempotency-Key` is optional but, when present, 8-128 visible ASCII. */
export function parseIdempotencyKey(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  if (!IDEMPOTENCY_KEY.test(value)) {
    throw new BadRequestException('Idempotency-Key must be 8-128 visible ASCII characters.');
  }
  return value;
}

export class CreateFeeRuleRequestDto {
  @IsUUID()
  billerId!: string;

  @IsIn(['FLAT', 'PERCENT_WITH_FLOOR', 'TIERED', 'ZERO'])
  formulaType!: string;

  @IsOptional()
  @Matches(MONEY_EGP)
  flatAmountEgp?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  rateBps?: number | null;

  @IsOptional()
  @Matches(MONEY_EGP)
  minFeeEgp?: string | null;

  @IsOptional()
  @Matches(MONEY_EGP)
  maxFeeEgp?: string | null;

  @IsOptional()
  @Matches(MONEY_EGP)
  tierThresholdEgp?: string | null;

  @IsISO8601()
  effectiveFrom!: string;

  @IsOptional()
  @IsISO8601()
  effectiveTo?: string | null;
}

export class CreatePromotionRequestDto {
  @IsUUID()
  billerId!: string;

  @IsString()
  @Length(3, 120)
  name!: string;

  @IsISO8601()
  startsAt!: string;

  @IsISO8601()
  endsAt!: string;

  @Matches(MONEY_EGP)
  feeOverrideEgp!: string;
}

export class UpdatePromotionRequestDto {
  @IsOptional()
  @IsIn(['SCHEDULED', 'ACTIVE', 'ENDED', 'DISABLED'])
  status?: string;

  @IsOptional()
  @IsISO8601()
  startsAt?: string | null;

  @IsOptional()
  @IsISO8601()
  endsAt?: string | null;

  @IsOptional()
  @Matches(MONEY_EGP)
  feeOverrideEgp?: string | null;
}

export class FeeRulesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  billerId?: string;

  @IsOptional()
  @IsISO8601()
  effectiveAt?: string;
}

export class PromotionsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  billerId?: string;

  @IsOptional()
  @IsIn(['SCHEDULED', 'ACTIVE', 'ENDED', 'DISABLED'])
  status?: string;
}
