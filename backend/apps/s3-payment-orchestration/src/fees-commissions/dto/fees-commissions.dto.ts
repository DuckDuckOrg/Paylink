import { MONEY_EGP, PaginationQueryDto } from '@paylink/platform';
import type { FeeFormulaType, PromotionStatus } from '@prisma/client';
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

export class CreateFeeRuleRequestDto {
  @IsUUID()
  billerId!: string;

  @IsIn(['FLAT', 'PERCENT_WITH_FLOOR', 'TIERED', 'ZERO'])
  formulaType!: FeeFormulaType;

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
  status?: PromotionStatus;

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
  status?: PromotionStatus;
}
