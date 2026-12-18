import { ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { Payment, PaymentStateHistory, RefundRequest } from '@prisma/client';
import type { PaymentSearchQueryDto } from './dto/payments.dto';
import type { PaymentSearchFilter } from './dto/payment-search.filter';
import type { PaymentActor, PaymentView } from './pay-bill.service';
import { toPaymentView } from './pay-bill.service';
import { PaymentReadDependencies } from './payment-read.dependencies';
import { PaymentRepository } from './repositories/payment.repository';

export interface PaymentSearchView {
  items: PaymentView[];
  nextCursor: string | null;
}

export interface PaymentDetailView extends PaymentView {
  closed: boolean;
  refundRequest: RefundRequest | null;
  history: PaymentStateHistory[];
}

export interface PaymentHistoryView {
  paymentRef: string;
  items: PaymentStateHistory[];
}

/** Owner-scoped read side of the payment API. */
@Injectable()
export class PaymentSearchService {
  constructor(
    private readonly repository: PaymentRepository,
    @Optional() private readonly readDeps?: PaymentReadDependencies,
  ) {}

  async searchPayments(
    query: PaymentSearchQueryDto,
    actor: PaymentActor = {},
  ): Promise<PaymentSearchView> {
    const filter = this.scopeSearch(query, actor);
    const rows = await this.repository.search(filter);
    const limit = filter.limit ?? 50;
    return {
      items: rows.map((row) => toPaymentView(row)),
      nextCursor: rows.length === limit ? (rows[rows.length - 1]?.paymentRef ?? null) : null,
    };
  }

  async getPayment(paymentRef: string, actor: PaymentActor = {}): Promise<PaymentDetailView> {
    const payment = await this.requirePayment(paymentRef);
    this.assertCanView(payment, actor);
    const [history, refundRequest] = await Promise.all([
      this.readDeps ? this.readDeps.historyRepo.findByPayment(paymentRef) : Promise.resolve([]),
      this.readDeps
        ? this.readDeps.refundRequests.findLatestForPayment(paymentRef)
        : Promise.resolve(null),
    ]);
    return {
      ...toPaymentView(payment),
      closed: this.readDeps ? this.readDeps.closedPolicy.isClosed(payment) : false,
      refundRequest,
      history,
    };
  }

  async getPaymentHistory(
    paymentRef: string,
    actor: PaymentActor = {},
  ): Promise<PaymentHistoryView> {
    const payment = await this.requirePayment(paymentRef);
    this.assertCanView(payment, actor);
    const items = this.readDeps ? await this.readDeps.historyRepo.findByPayment(paymentRef) : [];
    return { paymentRef, items };
  }

  private async requirePayment(paymentRef: string): Promise<Payment> {
    const payment = await this.repository.findByRef(paymentRef);
    if (!payment) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
    }
    return payment;
  }

  private assertCanView(payment: Payment, actor: PaymentActor): void {
    if (actor.actorType === 'STAFF') {
      return;
    }
    if (actor.actorId) {
      if (actor.actorType === 'CUSTOMER' && payment.customerId === actor.actorId) {
        return;
      }
      if (actor.actorType === 'AGENT' && payment.agentId === actor.actorId) {
        return;
      }
    }
    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: 'Payment is not visible to this actor.',
    });
  }

  private scopeSearch(query: PaymentSearchQueryDto, actor: PaymentActor): PaymentSearchFilter {
    const base: PaymentSearchFilter = {
      paymentRef: query.paymentRef,
      billerId: query.billerId,
      state: query.state,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      cursor: query.cursor,
      limit: query.limit,
    };
    if (actor.actorType === 'STAFF') {
      return { ...base, customerId: query.customerId, agentId: query.agentId };
    }
    if (!actor.actorId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Authenticated actor context is required.',
      });
    }
    if (actor.actorType === 'CUSTOMER') {
      if (query.customerId && query.customerId !== actor.actorId) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Customers may only search their own payments.',
        });
      }
      if (query.agentId) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Customers may not search by agent.',
        });
      }
      return { ...base, customerId: actor.actorId };
    }
    if (actor.actorType === 'AGENT') {
      if (query.agentId && query.agentId !== actor.actorId) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Agents may only search their own payments.',
        });
      }
      return { ...base, agentId: actor.actorId, customerId: query.customerId };
    }
    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: 'Unsupported actor type for payment search.',
    });
  }
}
