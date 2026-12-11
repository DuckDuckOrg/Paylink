import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { IsIn, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { VelocityFilter } from './velocity-filter.service';

class VelocityCheckDto {
  @IsIn(['CUSTOMER', 'AGENT'])
  subjectType!: 'CUSTOMER' | 'AGENT';

  @IsUUID()
  subjectId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  attemptId!: string;
}

/** Internal route called by S3 before a payment moves money. */
@Controller('internal/fraud')
export class InternalFraudController {
  constructor(private readonly velocity: VelocityFilter) {}

  @Post('velocity-checks')
  @HttpCode(200)
  async check(@Body() body: VelocityCheckDto): Promise<{ allowed: boolean }> {
    return this.velocity.check(body);
  }
}
