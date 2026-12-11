import { PaginationQueryDto } from '@paylink/platform';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { MONEY_EGP, PAYMENT_STATES } from '@paylink/platform';

export class FieldValueDto {
  @IsString()
  @Length(1, 64)
  fieldName!: string;

  @IsString()
  @MaxLength(512)
  value!: string;
}

export class InquiryRequestDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => FieldValueDto)
  fields!: FieldValueDto[];

  /** Required for batch-only billers such as NetCo: there is no real-time inquiry. */
  @IsOptional()
  @Matches(MONEY_EGP)
  amountEgp?: string;
}

export class ResolveUnknownRequestDto {
  @IsIn(['COMPLETED', 'FAILED'])
  outcome!: 'COMPLETED' | 'FAILED';

  @IsString()
  @Length(3, 500)
  evidence!: string;
}

export class PayRequestDto {
  @IsUUID()
  quoteId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => FieldValueDto)
  billerFields!: FieldValueDto[];

  @IsOptional()
  @IsUUID()
  customerId?: string;
}

export class RefundRequestCommandDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class RefundDecisionCommandDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class PaymentSearchQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  paymentRef?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  agentId?: string;

  @IsOptional()
  @IsUUID()
  billerId?: string;

  @IsOptional()
  @IsIn(PAYMENT_STATES)
  state?: (typeof PAYMENT_STATES)[number];

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;
}
