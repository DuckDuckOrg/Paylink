import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { authorizePaymentRead, ownerScope } from './domain/payment-access';
import { decodePaymentCursor, encodePaymentCursor } from './domain/payment-cursor';
import { toRefundRequestView, type PaymentDetail } from './domain/payment-detail';
import { toPaymentStateHistoryView, type PaymentHistoryView } from './domain/payment-history-view';
import type { PaymentPage } from './domain/payment-page';
import { toPaymentView } from './domain/payment-view';
import type { PaymentSearchQueryDto } from './dto/payments.dto';
import { PaymentClosedPolicy } from './payment-closed-policy.service';
import type { ActorContext } from './ports/actor-context.port';
import { PaymentRepository } from './repositories/payment.repository';
import { PaymentStateHistoryRepository } from './repositories/payment-state-history.repository';
import { RefundRecordRepository } from './repositories/refund-record.repository';
import { RefundRequestRepository } from './repositories/refund-request.repository';

/** Read use-cases for payments: search, detail and state history. */
@Injectable()
export class PaymentSearchService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly history: PaymentStateHistoryRepository,
    private readonly refundRequests: RefundRequestRepository,
    private readonly refundRecords: RefundRecordRepository,
    private readonly closed: PaymentClosedPolicy,
  ) {}

  async search(query: PaymentSearchQueryDto, actor: ActorContext): Promise<PaymentPage> {
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from.getTime() > to.getTime()) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: '`from` must not be after `to`.',
      });
    }

    const limit = query.limit ?? 25;
    const rows = await this.payments.search({
      paymentRef: query.paymentRef,
      customerId: query.customerId,
      agentId: query.agentId,
      billerId: query.billerId,
      state: query.state,
      from,
      to,
      after: query.cursor ? decodePaymentCursor(query.cursor) : undefined,
      ownerActor: ownerScope(actor),
      limit: limit + 1,
    });

    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return {
      items: items.map(toPaymentView),
      nextCursor:
        rows.length > limit && last
          ? encodePaymentCursor({ createdAt: last.createdAt, paymentRef: last.paymentRef })
          : null,
    };
  }

  async getDetail(paymentRef: string, actor: ActorContext): Promise<PaymentDetail> {
    const payment = await this.requirePayment(paymentRef, actor);
    const [history, refundRequests, refundRecords] = await Promise.all([
      this.history.findByPayment(paymentRef),
      this.refundRequests.findByPayment(paymentRef),
      this.refundRecords.findByPayment(paymentRef),
    ]);

    const open = refundRequests.find((request) => request.status === 'REQUESTED') ?? null;
    const refundRequest = open ?? refundRequests[0] ?? null;
    const holdReleasePosted = refundRecords.some(
      (record) => record.refundType === 'HOLD_RELEASE' && record.status === 'POSTED',
    );

    return {
      ...toPaymentView(payment),
      closed: this.closed.isClosed(payment, new Date(), {
        hasOpenRefundRequest: open !== null,
        holdReleasePosted,
      }),
      refundRequest: refundRequest ? toRefundRequestView(refundRequest) : null,
      history: history.map(toPaymentStateHistoryView),
    };
  }

  async getHistory(paymentRef: string, actor: ActorContext): Promise<PaymentHistoryView> {
    const payment = await this.requirePayment(paymentRef, actor);
    const history = await this.history.findByPayment(payment.paymentRef);
    return { paymentRef: payment.paymentRef, items: history.map(toPaymentStateHistoryView) };
  }

  /** Missing is 404 before ownership is checked; an unreadable payment is 403. */
  private async requirePayment(paymentRef: string, actor: ActorContext) {
    const payment = await this.payments.findByRef(paymentRef);
    if (!payment) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
    }
    authorizePaymentRead(payment, actor);
    return payment;
  }
}
