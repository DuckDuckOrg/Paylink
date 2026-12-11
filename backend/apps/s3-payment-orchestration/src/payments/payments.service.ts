import { Injectable, NotImplementedException } from '@nestjs/common';
import { PaymentRepository } from './repositories/payment.repository';
import type {
  InquiryRequestDto,
  PaymentSearchQueryDto,
  PayRequestDto,
  RefundDecisionCommandDto,
  RefundRequestCommandDto,
  ResolveUnknownRequestDto,
} from './dto/payments.dto';

@Injectable()
export class PaymentsService {
  constructor(protected readonly repository: PaymentRepository) {}

  async inquireBill(
    _billerId: string,
    _serviceId: string,
    _request: InquiryRequestDto,
  ): Promise<never> {
    throw new NotImplementedException('payments.inquire');
  }

  async payBill(_request: PayRequestDto): Promise<never> {
    throw new NotImplementedException('payments.pay');
  }

  async searchPayments(_query: PaymentSearchQueryDto): Promise<never> {
    throw new NotImplementedException('payments.search');
  }

  async getPayment(_paymentRef: string): Promise<never> {
    throw new NotImplementedException('payments.get');
  }

  async getPaymentHistory(_paymentRef: string): Promise<never> {
    throw new NotImplementedException('payments.history');
  }

  async resolveUnknownPayment(
    _paymentRef: string,
    _request: ResolveUnknownRequestDto,
  ): Promise<never> {
    throw new NotImplementedException('payments.resolveUnknown');
  }

  async requestRefund(_paymentRef: string, _request: RefundRequestCommandDto): Promise<never> {
    throw new NotImplementedException('refunds.request');
  }

  async approveRefund(
    _refundRequestId: string,
    _request: RefundDecisionCommandDto,
  ): Promise<never> {
    throw new NotImplementedException('refunds.approve');
  }

  async rejectRefund(_refundRequestId: string, _request: RefundDecisionCommandDto): Promise<never> {
    throw new NotImplementedException('refunds.reject');
  }
}
