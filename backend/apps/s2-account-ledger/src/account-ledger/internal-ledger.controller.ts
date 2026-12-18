import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { IsIn, IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import { MONEY_EGP } from '@paylink/platform';
import { PaymentHoldService } from './payment-hold.service';

class InternalHoldDto {
  @IsString()
  sagaId!: string;

  @IsString()
  step!: string;

  @IsString()
  paymentRef!: string;

  @IsUUID()
  walletId!: string;

  @Matches(MONEY_EGP)
  amountEgp!: string;

  @IsIn(['CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM'])
  actorType!: 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';

  @IsUUID()
  actorId!: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

class InternalSettleDto {
  @IsString()
  sagaId!: string;

  @IsString()
  step!: string;

  @Matches(MONEY_EGP)
  principalEgp!: string;

  @Matches(MONEY_EGP)
  feeEgp!: string;

  @Matches(MONEY_EGP)
  commissionEgp!: string;

  @IsIn(['CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM'])
  actorType!: 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';

  @IsUUID()
  actorId!: string;
}

class InternalReleaseDto {
  @IsString()
  sagaId!: string;

  @IsString()
  step!: string;

  @IsUUID()
  refundId!: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsIn(['CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM'])
  actorType!: 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';

  @IsUUID()
  actorId!: string;
}

@Controller('internal')
export class InternalLedgerController {
  constructor(private readonly holds: PaymentHoldService) {}

  @Get('customers/:customerId/wallet-context')
  getWalletContext(@Param('customerId') customerId: string) {
    return this.holds.getCustomerWalletContext(customerId);
  }

  @Get('ledger/holds/:paymentRef')
  getHoldStatus(@Param('paymentRef') paymentRef: string) {
    return this.holds.getHoldStatus(paymentRef);
  }

  @Post('ledger/holds')
  @HttpCode(200)
  placeHold(@Body() body: InternalHoldDto) {
    return this.holds.placeHold(body);
  }

  @Post('ledger/holds/:paymentRef/settle')
  @HttpCode(200)
  settleHold(@Param('paymentRef') paymentRef: string, @Body() body: InternalSettleDto) {
    return this.holds.settleHold({ ...body, paymentRef });
  }

  @Post('ledger/holds/:paymentRef/release')
  @HttpCode(200)
  releaseHold(@Param('paymentRef') paymentRef: string, @Body() body: InternalReleaseDto) {
    return this.holds.releaseHold({ ...body, paymentRef });
  }
}
