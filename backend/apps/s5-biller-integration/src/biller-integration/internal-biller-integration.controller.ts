import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, IsString, IsUUID, ValidateNested } from 'class-validator';
import { BillerIntegrationService } from './biller-integration.service';

class InternalFieldDto {
  @IsString()
  fieldName!: string;

  @IsString()
  value!: string;
}

class InternalInquireDto {
  @IsUUID()
  billerId!: string;

  @IsUUID()
  serviceId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InternalFieldDto)
  fields!: InternalFieldDto[];
}

class InternalPayDto {
  @IsString()
  paymentRef!: string;

  @IsUUID()
  billerId!: string;

  @IsUUID()
  serviceId!: string;

  @IsString()
  amountEgp!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InternalFieldDto)
  fields!: InternalFieldDto[];
}

class InternalStatusQueryDto {
  @IsString()
  paymentRef!: string;

  @IsUUID()
  billerId!: string;

  @IsUUID()
  serviceId!: string;

  @IsString()
  externalReference!: string;
}

@Controller('internal')
export class InternalBillerIntegrationController {
  constructor(private readonly integration: BillerIntegrationService) {}

  @Get('services/:serviceId')
  getServiceMetadataById(@Param('serviceId') serviceId: string) {
    return this.integration.getServiceMetadataById(serviceId);
  }

  @Get('billers/:billerId/services/:serviceId')
  getServiceMetadata(@Param('billerId') billerId: string, @Param('serviceId') serviceId: string) {
    return this.integration.getServiceMetadata(billerId, serviceId);
  }

  @Post('biller-integration/inquiries')
  @HttpCode(200)
  inquire(@Body() body: InternalInquireDto) {
    return this.integration.inquire(body);
  }

  @Post('biller-integration/payments')
  @HttpCode(200)
  pay(@Body() body: InternalPayDto) {
    return this.integration.pay(body);
  }

  @Post('biller-integration/status-queries')
  @HttpCode(200)
  queryStatus(@Body() body: InternalStatusQueryDto) {
    return this.integration.queryStatus(body);
  }
}
