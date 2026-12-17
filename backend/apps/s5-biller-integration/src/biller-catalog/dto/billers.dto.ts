import { PaginationQueryDto } from '@paylink/platform';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { BILLER_PROTOCOLS, FIELD_DATA_TYPES, SETTLEMENT_CYCLES } from '@paylink/platform';

export class BillersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  declare cursor?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includeDisabled?: boolean;
}

class CreateBillerServiceFieldDto {
  @IsString()
  fieldName!: string;

  @IsIn(FIELD_DATA_TYPES)
  dataType!: (typeof FIELD_DATA_TYPES)[number];

  @IsBoolean()
  required!: boolean;

  @IsOptional()
  @IsString()
  validationRegex?: string | null;

  @IsInt()
  @Min(1)
  displayOrder!: number;
}

class CreateBillerServiceDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsBoolean()
  enabled!: boolean;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateBillerServiceFieldDto)
  fields!: CreateBillerServiceFieldDto[];
}

export class CreateBillerRequestDto {
  @Matches(/^[A-Z0-9_]{3,32}$/)
  code!: string;

  @IsString()
  @Length(3, 120)
  name!: string;

  @IsIn(BILLER_PROTOCOLS)
  protocol!: (typeof BILLER_PROTOCOLS)[number];

  @IsString()
  @Length(2, 64)
  adapterKey!: string;

  @IsInt()
  @Min(1000)
  @Max(60000)
  timeoutMs!: number;

  @IsIn(SETTLEMENT_CYCLES)
  settlementCycle!: (typeof SETTLEMENT_CYCLES)[number];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateBillerServiceDto)
  services!: CreateBillerServiceDto[];
}

export class UpdateBillerRequestDto {
  @IsOptional()
  @IsString()
  @Length(3, 120)
  name?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(60000)
  timeoutMs?: number;
}
