import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { IsString, MaxLength } from 'class-validator';
import { RefundService } from './refund-service.service';

const SYSTEM_ACTOR_ID = '00000000-0000-4000-8000-000000000000';

class InternalCreditDto {
  @IsString()
  @MaxLength(40)
  paymentRef!: string;
}

/**
 * Internal S2 wallet credit called by S3's refund approval/recovery. The path
 * id is both the credit key and the ledger idempotency key.
 */
@Controller('internal/refunds')
export class InternalRefundsController {
  constructor(private readonly refunds: RefundService) {}

  @Post(':creditKey/credit')
  @HttpCode(200)
  creditRefund(
    @Param('creditKey') creditKey: string,
    @Body() body: InternalCreditDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (idempotencyKey !== creditKey) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'idempotency-key must equal the credit key.',
      });
    }
    return this.refunds.credit({
      idempotencyKey: creditKey,
      paymentRef: body.paymentRef,
      actorType: 'SYSTEM',
      actorId: SYSTEM_ACTOR_ID,
    });
  }
}
