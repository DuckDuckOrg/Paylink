import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AllowedActorTypes } from './actor-types.decorator';
import { CurrentActor } from './current-actor.decorator';
import { PaymentActorGuard } from './payment-actor.guard';
import type { PaymentDetail } from './domain/payment-detail';
import type { PaymentHistoryView } from './domain/payment-history-view';
import type { PaymentPage } from './domain/payment-page';
import { PaymentsService, type PaymentView } from './payments.service';
import { RequireStepUp } from '../step-up/require-step-up.decorator';
import type { ActorContext } from './ports/actor-context.port';
import {
  InquiryRequestDto,
  PaymentSearchQueryDto,
  PayRequestDto,
  RefundDecisionCommandDto,
  ResolveUnknownRequestDto,
  RefundRequestCommandDto,
} from './dto/payments.dto';

@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('billers/:billerId/services/:serviceId/inquiries')
  @HttpCode(200)
  @UseGuards(PaymentActorGuard)
  @AllowedActorTypes('CUSTOMER', 'AGENT')
  inquireBill(
    @Param('billerId') billerId: string,
    @Param('serviceId') serviceId: string,
    @Body() body: InquiryRequestDto,
    @CurrentActor() actor: ActorContext,
  ) {
    return this.payments.inquireBill(billerId, serviceId, body, actor);
  }

  @Post('payments')
  @UseGuards(PaymentActorGuard)
  @AllowedActorTypes('CUSTOMER', 'AGENT')
  async payBill(
    @Body() body: PayRequestDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentActor() actor: ActorContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PaymentView> {
    const result = await this.payments.payBill(body, idempotencyKey, actor);
    response.setHeader('Location', `/api/v1/payments/${result.paymentRef}`);
    return result;
  }

  @Get('payments')
  @UseGuards(PaymentActorGuard)
  @AllowedActorTypes('CUSTOMER', 'AGENT', 'STAFF')
  searchPayments(
    @Query() query: PaymentSearchQueryDto,
    @CurrentActor() actor: ActorContext,
  ): Promise<PaymentPage> {
    return this.payments.searchPayments(query, actor);
  }

  @Get('payments/:paymentRef')
  @UseGuards(PaymentActorGuard)
  @AllowedActorTypes('CUSTOMER', 'AGENT', 'STAFF')
  getPayment(
    @Param('paymentRef') paymentRef: string,
    @CurrentActor() actor: ActorContext,
  ): Promise<PaymentDetail> {
    return this.payments.getPayment(paymentRef, actor);
  }

  @Get('payments/:paymentRef/history')
  @UseGuards(PaymentActorGuard)
  @AllowedActorTypes('CUSTOMER', 'AGENT', 'STAFF')
  getPaymentHistory(
    @Param('paymentRef') paymentRef: string,
    @CurrentActor() actor: ActorContext,
  ): Promise<PaymentHistoryView> {
    return this.payments.getPaymentHistory(paymentRef, actor);
  }

  @Post('payments/:paymentRef/refunds')
  requestRefund(
    @Param('paymentRef') paymentRef: string,
    @Body() body: RefundRequestCommandDto,
  ): Promise<unknown> {
    return this.payments.requestRefund(paymentRef, body);
  }

  @Post('support/payments/:paymentRef/resolution')
  @HttpCode(200)
  resolveUnknownPayment(
    @Param('paymentRef') paymentRef: string,
    @Body() body: ResolveUnknownRequestDto,
  ): Promise<unknown> {
    return this.payments.resolveUnknownPayment(paymentRef, body);
  }

  @Post('refunds/:refundRequestId/approve')
  @RequireStepUp('REFUND_APPROVE')
  @HttpCode(200)
  approveRefund(
    @Param('refundRequestId') refundRequestId: string,
    @Body() body: RefundDecisionCommandDto,
  ): Promise<unknown> {
    return this.payments.approveRefund(refundRequestId, body);
  }

  @Post('refunds/:refundRequestId/reject')
  @RequireStepUp('REFUND_REJECT')
  @HttpCode(200)
  rejectRefund(
    @Param('refundRequestId') refundRequestId: string,
    @Body() body: RefundDecisionCommandDto,
  ): Promise<unknown> {
    return this.payments.rejectRefund(refundRequestId, body);
  }
}
