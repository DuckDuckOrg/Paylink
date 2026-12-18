import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PaymentsService, type PaymentActor } from './payments.service';
import { RequireStepUp } from '../step-up/require-step-up.decorator';
import {
  InquiryRequestDto,
  PaymentSearchQueryDto,
  PayRequestDto,
  RefundDecisionCommandDto,
  ResolveUnknownRequestDto,
  RefundRequestCommandDto,
} from './dto/payments.dto';

const header = (value: string | string[] | undefined): string | undefined =>
  (Array.isArray(value) ? value[0] : value) || undefined;

const actorFromHeaders = (headers: Record<string, string | string[] | undefined>): PaymentActor => {
  const roles = header(headers['x-actor-roles']);
  return {
    actorId: header(headers['x-actor-id']),
    actorType: header(headers['x-actor-type']),
    ...(roles
      ? {
          roles: roles
            .split(',')
            .map((role) => role.trim())
            .filter(Boolean),
        }
      : {}),
  };
};

@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('billers/:billerId/services/:serviceId/inquiries')
  @HttpCode(200)
  inquireBill(
    @Param('billerId') billerId: string,
    @Param('serviceId') serviceId: string,
    @Body() body: InquiryRequestDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.payments.inquireBill(billerId, serviceId, body, actorFromHeaders(headers));
  }

  @Post('payments')
  async payBill(
    @Body() body: PayRequestDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res({ passthrough: true }) res?: Response,
  ): Promise<unknown> {
    const result = await this.payments.payBill(
      body,
      header(headers['idempotency-key']),
      actorFromHeaders(headers),
    );
    if (res && result?.paymentRef) {
      res.setHeader('Location', `/api/v1/payments/${result.paymentRef}`);
    }
    return result;
  }

  @Get('payments')
  searchPayments(
    @Query() query: PaymentSearchQueryDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.payments.searchPayments(query, actorFromHeaders(headers));
  }

  @Get('payments/:paymentRef')
  getPayment(
    @Param('paymentRef') paymentRef: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.payments.getPayment(paymentRef, actorFromHeaders(headers));
  }

  @Get('payments/:paymentRef/history')
  getPaymentHistory(
    @Param('paymentRef') paymentRef: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.payments.getPaymentHistory(paymentRef, actorFromHeaders(headers));
  }

  @Post('payments/:paymentRef/refunds')
  requestRefund(
    @Param('paymentRef') paymentRef: string,
    @Body() body: RefundRequestCommandDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.payments.requestRefund(
      paymentRef,
      body,
      header(headers['idempotency-key']),
      actorFromHeaders(headers),
    );
  }

  @Post('support/payments/:paymentRef/resolution')
  @HttpCode(200)
  resolveUnknownPayment(
    @Param('paymentRef') paymentRef: string,
    @Body() body: ResolveUnknownRequestDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.payments.resolveUnknownPayment(paymentRef, body, actorFromHeaders(headers));
  }

  @Post('refunds/:refundRequestId/approve')
  @RequireStepUp('REFUND_APPROVE')
  @HttpCode(200)
  approveRefund(
    @Param('refundRequestId') refundRequestId: string,
    @Body() body: RefundDecisionCommandDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.payments.approveRefund(
      refundRequestId,
      body,
      header(headers['idempotency-key']),
      actorFromHeaders(headers),
    );
  }

  @Post('refunds/:refundRequestId/reject')
  @RequireStepUp('REFUND_REJECT')
  @HttpCode(200)
  rejectRefund(
    @Param('refundRequestId') refundRequestId: string,
    @Body() body: RefundDecisionCommandDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<unknown> {
    return this.payments.rejectRefund(
      refundRequestId,
      body,
      header(headers['idempotency-key']),
      actorFromHeaders(headers),
    );
  }
}
