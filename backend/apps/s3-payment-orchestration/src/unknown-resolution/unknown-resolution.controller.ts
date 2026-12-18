import { Body, Controller, Headers, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { AllowedActorTypes } from '../payments/actor-types.decorator';
import { CurrentActor } from '../payments/current-actor.decorator';
import type { PaymentView } from '../payments/domain/payment-view';
import { ResolveUnknownRequestDto } from '../payments/dto/payments.dto';
import { PaymentActorGuard } from '../payments/payment-actor.guard';
import type { ActorContext } from '../payments/ports/actor-context.port';
import { RequireStepUp } from '../step-up/require-step-up.decorator';
import { UnknownResolutionService } from './unknown-resolution-service.service';

@Controller()
export class UnknownResolutionController {
  constructor(private readonly resolution: UnknownResolutionService) {}

  @Post('support/payments/:paymentRef/resolution')
  @RequireStepUp('PAYMENT_RESOLVE')
  @UseGuards(PaymentActorGuard)
  @AllowedActorTypes('STAFF')
  @HttpCode(200)
  resolve(
    @Param('paymentRef') paymentRef: string,
    @Body() body: ResolveUnknownRequestDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentActor() actor: ActorContext,
  ): Promise<PaymentView> {
    return this.resolution.resolveUnknownPayment(paymentRef, body, idempotencyKey, actor);
  }
}
