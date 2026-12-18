import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { ActorType, Payment } from '@prisma/client';
import { isUUID } from 'class-validator';
import { FeeRuleRepository } from '../fees-commissions/repositories/fee-rule.repository';
import { PromotionRepository } from '../fees-commissions/repositories/promotion.repository';
import { QuoteRepository } from '../fees-commissions/repositories/quote.repository';
import { QuoteFactory, type QuoteView } from '../fees-commissions/quote-factory.service';
import type {
  InquiryRequestDto,
  PaymentSearchQueryDto,
  PayRequestDto,
  RefundDecisionCommandDto,
  RefundRequestCommandDto,
  ResolveUnknownRequestDto,
} from './dto/payments.dto';
import {
  PayBillDependencies,
  type PaymentActor,
  type PaymentView,
  executePayBill,
  toPaymentView,
} from './pay-bill.service';
import { PaymentReadDependencies } from './payment-read.dependencies';
import { PaymentSearchService } from './payment-search-service.service';
import type {
  PaymentDetailView,
  PaymentHistoryView,
  PaymentSearchView,
} from './payment-search-service.service';
import {
  RefundDependencies,
  executeApproveRefund,
  executeRejectRefund,
  executeRequestRefund,
} from './refund.service';
import { BillerCatalogPort, type CatalogFieldRule } from './ports/biller-catalog-port.port';
import { BillerIntegrationPort } from './ports/biller-integration-port.port';
import { PaymentRepository } from './repositories/payment.repository';

export type { PaymentActor, PaymentView };
export type {
  PaymentSearchView,
  PaymentDetailView,
  PaymentHistoryView,
} from './payment-search-service.service';

const MIN_BILL_MINOR = 500n;
const MAX_BILL_MINOR = 1_000_000n;
const toMinor = (amount: string): bigint => BigInt(Money.from(amount).amount.replace('.', ''));

@Injectable()
export class PaymentsService {
  constructor(
    protected readonly repository: PaymentRepository,
    private readonly catalog: BillerCatalogPort,
    private readonly integration: BillerIntegrationPort,
    private readonly feeRules: FeeRuleRepository,
    private readonly promotions: PromotionRepository,
    private readonly quotes: QuoteRepository,
    private readonly quoteFactory: QuoteFactory,
    @Optional() private readonly payDeps?: PayBillDependencies,
    @Optional() private readonly readDeps?: PaymentReadDependencies,
    @Optional() private readonly refundDeps?: RefundDependencies,
    @Optional() private readonly searchService?: PaymentSearchService,
  ) {}

  async inquireBill(
    billerId: string,
    serviceId: string,
    request: InquiryRequestDto,
    actor: PaymentActor = {},
  ): Promise<QuoteView> {
    if (!actor.actorId || !isUUID(actor.actorId)) {
      throw new ForbiddenException('Authenticated actor context is required.');
    }

    const descriptor = await this.catalog.getService(billerId, serviceId);
    if (!descriptor) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Biller or service not found.' });
    }
    if (!descriptor.billerEnabled || !descriptor.serviceEnabled) {
      throw new UnprocessableEntityException({
        code: 'BILLER_DISABLED',
        message: 'Biller or service is disabled.',
      });
    }

    this.validateFields(descriptor.inputFields, request.fields);

    let billAmountEgp: string;
    if (descriptor.settlementCycle === 'BATCH') {
      if (!request.amountEgp) {
        throw new UnprocessableEntityException({
          code: 'UNPROCESSABLE_ENTITY',
          message: 'Batch-only billers require amountEgp in the inquiry request.',
        });
      }
      billAmountEgp = Money.from(request.amountEgp).amount;
    } else {
      const result = await this.integration.inquire({
        billerId,
        serviceId,
        fields: request.fields,
      });
      billAmountEgp = Money.from(result.amountEgp).amount;
    }

    const minor = toMinor(billAmountEgp);
    if (minor < MIN_BILL_MINOR || minor > MAX_BILL_MINOR) {
      throw new UnprocessableEntityException({
        code: 'PAYMENT_LIMIT_EXCEEDED',
        message: 'Bill amount must be between 5.00 and 10000.00 EGP.',
      });
    }

    const now = new Date();
    const rule = await this.feeRules.findEffective(billerId, now);
    if (!rule) {
      throw new UnprocessableEntityException({
        code: 'UNPROCESSABLE_ENTITY',
        message: 'No effective fee rule configured for this biller.',
      });
    }
    const promotion = await this.promotions.findActive(billerId, now);

    const draft = this.quoteFactory.build({
      customerId: actor.actorId,
      billerId,
      serviceId,
      amountEgp: billAmountEgp,
      rule,
      promotion,
      fields: request.fields,
      now,
    });
    const saved = await this.quotes.create(draft);
    return this.quoteFactory.toView(saved, billerId);
  }

  async payBill(
    request: PayRequestDto,
    idempotencyKey?: string,
    actor: PaymentActor = {},
  ): Promise<PaymentView> {
    if (!this.payDeps) {
      throw new ServiceUnavailableException('payments.pay');
    }
    return executePayBill(this.payDeps, request, idempotencyKey, actor);
  }

  private searchRuntime(): PaymentSearchService {
    return this.searchService ?? new PaymentSearchService(this.repository, this.readDeps);
  }

  searchPayments(
    query: PaymentSearchQueryDto,
    actor: PaymentActor = {},
  ): Promise<PaymentSearchView> {
    return this.searchRuntime().searchPayments(query, actor);
  }

  getPayment(paymentRef: string, actor: PaymentActor = {}): Promise<PaymentDetailView> {
    return this.searchRuntime().getPayment(paymentRef, actor);
  }

  getPaymentHistory(paymentRef: string, actor: PaymentActor = {}): Promise<PaymentHistoryView> {
    return this.searchRuntime().getPaymentHistory(paymentRef, actor);
  }

  async resolveUnknownPayment(
    paymentRef: string,
    request: ResolveUnknownRequestDto,
    actor: PaymentActor = {},
  ): Promise<PaymentView> {
    if (
      actor.actorType !== 'STAFF' ||
      !(actor.roles ?? []).some((role) => role.toUpperCase() === 'SUPPORT')
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only support staff may resolve Unknown payments.',
      });
    }
    if (!this.payDeps) {
      throw new ServiceUnavailableException('payments.resolveUnknown');
    }

    const payment = await this.requirePayment(paymentRef);
    if (payment.state !== 'UNKNOWN') {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: `Payment ${paymentRef} is ${payment.state}, not UNKNOWN.`,
      });
    }
    const hold = await this.payDeps.ledger.getHoldStatus(paymentRef);
    if (!hold || hold.status !== 'ACTIVE') {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: `Payment ${paymentRef} has no active funds hold to resolve.`,
      });
    }

    const now = new Date();
    const evidence = request.evidence.slice(0, 255);
    const actorId = actor.actorId ?? 'system';
    const actorType = 'STAFF' as ActorType;

    if (request.outcome === 'COMPLETED') {
      const commission = payment.agentId
        ? this.payDeps.commissionCalculator.calculate(Money.from(String(payment.feeEgp)).amount)
        : { baseFeeEgp: Money.from(String(payment.feeEgp)).amount, rateBps: 0, amountEgp: '0.00' };
      const settle = await this.payDeps.ledger.settleHold({
        sagaId: `unknown:${paymentRef}`,
        step: 'SETTLE_HOLD',
        paymentRef,
        principalEgp: Money.from(String(payment.amountEgp)).amount,
        feeEgp: Money.from(String(payment.feeEgp)).amount,
        commissionEgp: commission.amountEgp,
        actorType: 'STAFF',
        actorId,
      });
      const refundDeadline = this.payDeps.businessCalendar.refundDeadline(now, 30);

      return this.payDeps.runTx(async (tx) => {
        const updated = await tx.transitionPayment({
          paymentRef,
          expectedState: 'UNKNOWN',
          expectedStateVersion: payment.stateVersion,
          toState: 'COMPLETED',
          completedAt: now,
          refundDeadline,
          occurredAt: now,
        });
        await tx.appendHistory({
          historyId: randomUUID(),
          paymentRef,
          fromState: 'UNKNOWN',
          toState: 'COMPLETED',
          transitionEvent: 'UNKNOWN_RESOLVED_COMPLETED',
          expectedStateVersion: updated.stateVersion - 1,
          actorType,
          actorId,
          reason: evidence,
          occurredAt: now,
        });
        const audit = await tx.appendAudit({
          auditId: randomUUID(),
          actorType,
          actorId,
          actorLabel: `staff:${actorId}`.slice(0, 80),
          action: 'UNKNOWN_RESOLVED_COMPLETED',
          entityType: 'Payment',
          entityId: paymentRef,
          paymentRef,
          reason: evidence,
          occurredAt: now,
          retentionUntil: this.auditRetention(now),
        });
        if (payment.agentId && Number(commission.amountEgp) > 0) {
          await tx.createCommission({
            commissionId: randomUUID(),
            paymentRef,
            agentId: payment.agentId,
            settlementId: settle.settlementId || null,
            ledgerTransactionId: settle.ledgerTransactionId || null,
            baseFeeEgp: commission.baseFeeEgp,
            rateBps: commission.rateBps,
            amountEgp: commission.amountEgp,
            status: 'ACCRUED',
            auditId: audit.auditId,
            accruedAt: now,
          });
        }
        await tx.appendOutbox({
          eventType: 'payment.result',
          aggregateType: 'PaymentResult',
          aggregateId: paymentRef,
          payload: {
            paymentRef,
            customerId: payment.customerId,
            state: 'COMPLETED',
            resolvedBy: actorId,
          },
          occurredAt: now,
        });
        await tx.markRetriesDone(paymentRef);
        return toPaymentView(updated);
      });
    }

    const refundId = randomUUID();
    const released = await this.payDeps.ledger.releaseHold({
      sagaId: `unknown:${paymentRef}`,
      step: 'RELEASE_HOLD',
      paymentRef,
      refundId,
      reason: evidence,
      actorType: 'STAFF',
      actorId,
    });
    await this.payDeps.fraud.releaseAllowance({
      customerId: payment.customerId,
      businessDate: this.payDeps.businessCalendar.cairoDate(now),
      totalEgp: Money.from(String(payment.totalEgp)).amount,
    });

    return this.payDeps.runTx(async (tx) => {
      const updated = await tx.transitionPayment({
        paymentRef,
        expectedState: 'UNKNOWN',
        expectedStateVersion: payment.stateVersion,
        toState: 'FAILED',
        rejectionReason: evidence,
        occurredAt: now,
      });
      await tx.appendHistory({
        historyId: randomUUID(),
        paymentRef,
        fromState: 'UNKNOWN',
        toState: 'FAILED',
        transitionEvent: 'UNKNOWN_RESOLVED_FAILED',
        expectedStateVersion: updated.stateVersion - 1,
        actorType,
        actorId,
        reason: evidence,
        occurredAt: now,
      });
      const audit = await tx.appendAudit({
        auditId: randomUUID(),
        actorType,
        actorId,
        actorLabel: `staff:${actorId}`.slice(0, 80),
        action: 'UNKNOWN_RESOLVED_FAILED',
        entityType: 'Payment',
        entityId: paymentRef,
        paymentRef,
        reason: evidence,
        occurredAt: now,
        retentionUntil: this.auditRetention(now),
      });
      await tx.createRefundRecord({
        refundId,
        paymentRef,
        refundRequestId: null,
        refundType: 'HOLD_RELEASE',
        principalEgp: Money.from(String(payment.amountEgp)).amount,
        feeEgp: Money.from(String(payment.feeEgp)).amount,
        commissionEgp: '0.00',
        status: 'POSTED',
        ledgerTransactionId: released.ledgerTransactionId || null,
        auditId: audit.auditId,
        reason: evidence,
      });
      await tx.appendOutbox({
        eventType: 'payment.result',
        aggregateType: 'PaymentResult',
        aggregateId: paymentRef,
        payload: {
          paymentRef,
          customerId: payment.customerId,
          state: 'FAILED',
          reason: evidence,
          resolvedBy: actorId,
        },
        occurredAt: now,
      });
      await tx.markRetriesDone(paymentRef);
      return toPaymentView(updated);
    });
  }

  async requestRefund(
    paymentRef: string,
    request: RefundRequestCommandDto,
    idempotencyKey?: string,
    actor: PaymentActor = {},
  ): Promise<unknown> {
    if (!this.refundDeps) {
      throw new ServiceUnavailableException('refunds.request');
    }
    return executeRequestRefund(this.refundDeps, paymentRef, request, idempotencyKey, actor);
  }

  async approveRefund(
    refundRequestId: string,
    request: RefundDecisionCommandDto,
    idempotencyKey?: string,
    actor: PaymentActor = {},
  ): Promise<unknown> {
    if (!this.refundDeps) {
      throw new ServiceUnavailableException('refunds.approve');
    }
    return executeApproveRefund(this.refundDeps, refundRequestId, request, idempotencyKey, actor);
  }

  async rejectRefund(
    refundRequestId: string,
    request: RefundDecisionCommandDto,
    idempotencyKey?: string,
    actor: PaymentActor = {},
  ): Promise<unknown> {
    if (!this.refundDeps) {
      throw new ServiceUnavailableException('refunds.reject');
    }
    return executeRejectRefund(this.refundDeps, refundRequestId, request, idempotencyKey, actor);
  }

  private async requirePayment(paymentRef: string): Promise<Payment> {
    const payment = await this.repository.findByRef(paymentRef);
    if (!payment) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
    }
    return payment;
  }

  private auditRetention(now: Date): Date {
    const until = new Date(now);
    until.setFullYear(until.getFullYear() + 7);
    return until;
  }

  private validateFields(
    rules: CatalogFieldRule[],
    submitted: Array<{ fieldName: string; value: string }>,
  ): void {
    const byName = new Map(submitted.map((item) => [item.fieldName, item.value]));

    for (const rule of rules) {
      const value = byName.get(rule.fieldName);
      if (rule.required && (!value || value.trim().length === 0)) {
        throw new UnprocessableEntityException({
          code: 'INVALID_FIELD_VALUE',
          message: `Missing required field ${rule.fieldName}.`,
        });
      }
      if (value === undefined) {
        continue;
      }
      if (rule.dataType === 'NUMBER' && !/^-?\d+(\.\d+)?$/.test(value)) {
        throw new UnprocessableEntityException({
          code: 'INVALID_FIELD_VALUE',
          message: `Field ${rule.fieldName} must be numeric.`,
        });
      }
      if (rule.dataType === 'PHONE' && !/^\+?0?\d{8,15}$/.test(value)) {
        throw new UnprocessableEntityException({
          code: 'INVALID_FIELD_VALUE',
          message: `Field ${rule.fieldName} must be a valid phone number.`,
        });
      }
      if (rule.validationRegex) {
        const regex = new RegExp(rule.validationRegex);
        if (!regex.test(value)) {
          throw new UnprocessableEntityException({
            code: 'INVALID_FIELD_VALUE',
            message: `Field ${rule.fieldName} failed format validation.`,
          });
        }
      }
    }
  }
}
