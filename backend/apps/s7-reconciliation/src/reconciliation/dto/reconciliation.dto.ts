import { PaginationQueryDto } from '@paylink/platform';
import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import {
  DISCREPANCY_STATUSES,
  DISCREPANCY_TYPES,
  RECONCILIATION_RUN_STATUSES,
} from '@paylink/platform';

export class ReconciliationReportsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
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
  @IsString()
  date!: string;

  @IsOptional()
  @IsUUID()
  billerId?: string;
}
