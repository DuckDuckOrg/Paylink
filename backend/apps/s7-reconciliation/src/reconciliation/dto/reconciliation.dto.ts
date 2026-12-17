import { PaginationQueryDto } from '@paylink/platform';
import { IsIn, IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import {
  DISCREPANCY_STATUSES,
  DISCREPANCY_TYPES,
  RECONCILIATION_RUN_STATUSES,
} from '@paylink/platform';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class ReconciliationReportsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Matches(DATE_ONLY)
  businessDate?: string;

  @IsOptional()
  @IsUUID()
  billerId?: string;

  @IsOptional()
  @IsIn(RECONCILIATION_RUN_STATUSES)
  status?: (typeof RECONCILIATION_RUN_STATUSES)[number];
}

export class DiscrepanciesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  runId?: string;

  @IsOptional()
  @IsIn(DISCREPANCY_STATUSES)
  status?: (typeof DISCREPANCY_STATUSES)[number];

  @IsOptional()
  @IsIn(DISCREPANCY_TYPES)
  type?: (typeof DISCREPANCY_TYPES)[number];

  @IsOptional()
  @IsString()
  paymentRef?: string;
}

export class DailyTotalsQueryDto {
  @Matches(DATE_ONLY)
  date!: string;

  @IsOptional()
  @IsUUID()
  billerId?: string;
}
