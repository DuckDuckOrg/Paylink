import { PaginationQueryDto } from '@paylink/platform';
import { IsIn, IsISO8601, IsOptional, IsString, IsUUID } from 'class-validator';
import { ACTOR_TYPES } from '@paylink/platform';

export class AuditSearchQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(ACTOR_TYPES)
  actorType?: (typeof ACTOR_TYPES)[number];

  @IsOptional()
  @IsUUID()
  actorId?: string;

  @IsOptional()
  @IsString()
  action?: string;

  @IsOptional()
  @IsString()
  entityType?: string;

  @IsOptional()
  @IsString()
  entityId?: string;

  @IsOptional()
  @IsString()
  paymentRef?: string;

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;
}
