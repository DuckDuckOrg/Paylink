import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { RequireStepUp } from '../step-up/require-step-up.decorator';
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
  inquireBill(
    @Param('billerId') billerId: string,
    @Param('serviceId') serviceId: string,
    @Body() body: InquiryRequestDto,
  ): Promise<unknown> {
    return this.payments.inquireBill(billerId, serviceId, body);
  }

  @Post('payments')
  payBill(@Body() body: PayRequestDto): Promise<unknown> {
    return this.payments.payBill(body);
  }

  @Get('payments')
  searchPayments(@Query() query: PaymentSearchQueryDto): Promise<unknown> {
    return this.payments.searchPayments(query);
  }

  @Get('payments/:paymentRef')
  getPayment(@Param('paymentRef') paymentRef: string): Promise<unknown> {
    return this.payments.getPayment(paymentRef);
  }

  @Get('payments/:paymentRef/history')
  getPaymentHistory(@Param('paymentRef') paymentRef: string): Promise<unknown> {
    return this.payments.getPaymentHistory(paymentRef);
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
