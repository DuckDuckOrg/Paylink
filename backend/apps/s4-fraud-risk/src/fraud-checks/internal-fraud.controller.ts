import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { MONEY_EGP } from '@paylink/platform';
import { AmountTierLimitFilter, type LimitCheckDecision } from './amount-tier-limit-filter.service';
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

class LimitCheckDto {
  @IsUUID()
  customerId!: string;

  @IsIn(['BASIC', 'VERIFIED'])
  verificationTier!: 'BASIC' | 'VERIFIED';

  @Matches(MONEY_EGP)
  amountEgp!: string;

  @Matches(MONEY_EGP)
  totalEgp!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  paymentRef!: string;

  @IsOptional()
  @IsISO8601()
  occurredAt?: string;
}

class LimitReleaseDto {
  @IsUUID()
  customerId!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  businessDate!: string;

  @Matches(MONEY_EGP)
  totalEgp!: string;
}

/** Internal route called by S3 before a payment moves money. */
@Controller('internal/fraud')
export class InternalFraudController {
  constructor(
    private readonly velocity: VelocityFilter,
    private readonly limits: AmountTierLimitFilter,
  ) {}

  @Post('velocity-checks')
  @HttpCode(200)
  async check(@Body() body: VelocityCheckDto): Promise<{ allowed: boolean }> {
    return this.velocity.check(body);
  }

  @Post('limit-checks')
  @HttpCode(200)
  async checkLimit(@Body() body: LimitCheckDto): Promise<LimitCheckDecision> {
    return this.limits.reserveAndCheck({
      customerId: body.customerId,
      verificationTier: body.verificationTier,
      amountEgp: body.amountEgp,
      totalEgp: body.totalEgp,
      paymentRef: body.paymentRef,
      occurredAt: body.occurredAt ? new Date(body.occurredAt) : undefined,
    });
  }

  @Post('limit-releases')
  @HttpCode(200)
  async releaseLimit(@Body() body: LimitReleaseDto): Promise<{ released: true }> {
    await this.limits.release(body);
    return { released: true };
  }
}
