import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GatewayTimeoutException,
  HttpException,
  Injectable,
  NotFoundException,
  NotImplementedException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { IdempotencyRecord, Payment, PaymentActorType, Quote } from '@prisma/client';
import {
  toRefundRequestView,
  type PaymentDetail,
  type RefundRequestView,
} from './domain/payment-detail';
import type { PaymentHistoryView } from './domain/payment-history-view';
import type { PaymentPage } from './domain/payment-page';
import { toPaymentView, type PaymentView } from './domain/payment-view';
import { refundEligibility } from './domain/refund-eligibility';
import type { PaymentSearchQueryDto } from './dto/payments.dto';
import { PaymentSearchService } from './payment-search-service.service';
import { AgentCommissionRepository } from '../fees-commissions/repositories/agent-commission.repository';
import { QuoteRepository } from '../fees-commissions/repositories/quote.repository';
import { FeesCommissionsPort } from '../fees-commissions/ports/fees-commissions-port.port';
import { BusinessCalendar } from './business-calendar.service';
import { payloadHash } from './domain/payload-hash';
import type {
  InquiryRequestDto,
  PayRequestDto,
  RefundDecisionCommandDto,
  RefundRequestCommandDto,
} from './dto/payments.dto';
import { IdempotencyStore, requireIdempotencyKey } from './idempotency-store.service';
import { PaymentBlockPolicy } from './payment-block-policy.service';
import { PaymentReferenceGenerator } from './payment-reference-generator.service';
import { PaymentTransactionManager } from './payment-transaction-manager.service';
import type { ActorContext } from './ports/actor-context.port';
import { BillerCatalogPort, type BillerServiceDescriptor } from './ports/biller-catalog-port.port';
import {
  BillerIntegrationError,
  BillerIntegrationPort,
  type FieldValue,
} from './ports/biller-integration-port.port';
import { FraudCheckPort } from './ports/fraud-check-port.port';
import { LedgerPort, type LedgerStepCommand } from './ports/ledger-port.port';
import { OutboxPort } from './ports/outbox-port.port';
import { AuditPort } from './ports/audit-port.port';
import { RefundResumePort, type RefundCredit } from './ports/refund-resume.port';
import { WalletLookupPort } from './ports/wallet-lookup.port';
import { PaymentRepository } from './repositories/payment.repository';
import { PaymentRetryRepository } from './repositories/payment-retry.repository';
import { RefundRecordRepository } from './repositories/refund-record.repository';
import { RefundRequestRepository } from './repositories/refund-request.repository';
import { SagaRepository } from './repositories/saga.repository';
import { RetryPolicy } from './retry-policy.service';
import { REFUND_SAGA_STEPS } from './payment-saga-definitions';
import { SagaCoordinator, type SagaStepHandler } from './saga-coordinator.service';
import { RefundCompletionService } from './refund-completion.service';
import { PaymentUnitOfWork } from './unit-of-work.port';
import { isSupport } from './domain/payment-access';

export interface RefundNoOpView {
  paymentRef: string;
  status: 'REJECTED';
  reasonCode: 'HOLD_ALREADY_RELEASED';
  priorState: string;
  refundDeadline: string | null;
}

export type RefundRequestResult = RefundRequestView | RefundNoOpView;

export const REFUND_REQUEST_ENDPOINT = 'POST /payments/{paymentRef}/refunds';
export const REFUND_APPROVE_ENDPOINT = 'POST /refunds/{refundRequestId}/approve';
export const REFUND_REJECT_ENDPOINT = 'POST /refunds/{refundRequestId}/reject';

export interface QuoteView {
  quoteId: string;
  billerId: string;
  serviceId: string;
  amountEgp: string;
  feeEgp: string;
  totalEgp: string;
  currency: string;
  feeRuleVersion: number;
  promotionId: string | null;
  createdAt: string;
  expiresAt: string;
}

export type { PaymentView } from './domain/payment-view';

class HoldRefusedError extends Error {}

const PAY_COMMAND_ENDPOINT = 'POST /payments';
const MIN_BILL_MINOR = 500n;
const MAX_BILL_MINOR = 1_000_000n;

const minor = (amount: Money): bigint => BigInt(amount.amount.replace('.', ''));

/**
 * S3's payment orchestration. `inquireBill` prices a bill into a five-minute
 * quote without moving funds. `payBill` is the documented T1-T8/T19 lifecycle:
 * every payment transition is one local commit, every money move is an S2 saga
 * step keyed by `(sagaId, step)`, and silence keeps the hold.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly quotes: QuoteRepository,
    private readonly payments: PaymentRepository,
    private readonly retries: PaymentRetryRepository,
    private readonly commissions: AgentCommissionRepository,
    private readonly idempotency: IdempotencyStore,
    private readonly transactions: PaymentTransactionManager,
    private readonly references: PaymentReferenceGenerator,
    private readonly blocks: PaymentBlockPolicy,
    private readonly sagas: SagaCoordinator,
    private readonly calendar: BusinessCalendar,
    private readonly retryPolicy: RetryPolicy,
    private readonly fees: FeesCommissionsPort,
    private readonly catalog: BillerCatalogPort,
    private readonly biller: BillerIntegrationPort,
    private readonly fraud: FraudCheckPort,
    private readonly ledger: LedgerPort,
    private readonly wallets: WalletLookupPort,
    private readonly refunds: RefundRecordRepository,
    private readonly refundRequests: RefundRequestRepository,
    private readonly refundResume: RefundResumePort,
    private readonly outbox: OutboxPort,
    private readonly audit: AuditPort,
    private readonly sagaRows: SagaRepository,
    private readonly completion: RefundCompletionService,
    private readonly unitOfWork: PaymentUnitOfWork,
    private readonly search: PaymentSearchService,
  ) {}

  private now(): Date {
    return new Date();
  }

  // ---------------------------------------------------------------- inquiry

  async inquireBill(
    billerId: string,
    serviceId: string,
    request: InquiryRequestDto,
    actor: ActorContext,
  ): Promise<QuoteView> {
    const descriptor = await this.catalog.getService(billerId, serviceId);
    if (!descriptor) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Biller service not found.',
      });
    }
    if (!descriptor.enabled) {
      throw new UnprocessableEntityException({
        code: 'BILLER_DISABLED',
        message: 'This biller service is disabled.',
      });
    }

    this.validateFields(descriptor, request.fields);

    const at = this.now();
    let amount: Money;
    if (descriptor.batchOnly) {
      if (!request.amountEgp) {
        throw new UnprocessableEntityException({
          code: 'AMOUNT_REQUIRED',
          message: 'amountEgp is required for a batch-only biller.',
        });
      }
      amount = Money.from(request.amountEgp);
    } else {
      const inquiry = await this.inquireBiller(descriptor, request.fields);
      if (!inquiry.amountEgp) {
        throw new UnprocessableEntityException({
          code: 'BILLER_INQUIRY_FAILED',
          message: inquiry.message ?? 'The biller did not return a bill amount.',
        });
      }
      amount = Money.from(inquiry.amountEgp);
    }
    this.assertBillAmount(amount);

    const quote = await this.fees.quote({
      billerId,
      billerServiceId: serviceId,
      customerId: actor.actorId,
      amount,
      payloadHash: payloadHash({
        billerId,
        serviceId,
        fields: request.fields,
        amountEgp: amount.amount,
      }),
      at,
    });

    return this.toQuoteView(quote, billerId, serviceId);
  }

  private validateFields(descriptor: BillerServiceDescriptor, fields: FieldValue[]): void {
    const definitions = new Map(
      descriptor.fields.map((definition) => [definition.fieldName, definition]),
    );

    for (const field of fields) {
      const definition = definitions.get(field.fieldName);
      if (!definition) {
        throw new UnprocessableEntityException({
          code: 'INVALID_FIELD_VALUE',
          message: `Unknown field ${field.fieldName}.`,
        });
      }
      if (definition.regex && !new RegExp(definition.regex).test(field.value)) {
        throw new UnprocessableEntityException({
          code: 'INVALID_FIELD_VALUE',
          message: `Field ${field.fieldName} has an invalid value.`,
        });
      }
    }

    for (const definition of descriptor.fields) {
      if (
        definition.required &&
        !fields.some((field) => field.fieldName === definition.fieldName)
      ) {
        throw new UnprocessableEntityException({
          code: 'INVALID_FIELD_VALUE',
          message: `Field ${definition.fieldName} is required.`,
        });
      }
    }
  }

  private async inquireBiller(descriptor: BillerServiceDescriptor, fields: FieldValue[]) {
    try {
      return await this.biller.inquire(descriptor.billerId, descriptor.serviceId, fields);
    } catch (error) {
      throw this.billerError(error);
    }
  }

  private billerError(error: unknown): HttpException {
    if (error instanceof BillerIntegrationError) {
      if (error.kind === 'TIMEOUT') {
        return new GatewayTimeoutException({
          code: 'BILLER_TIMEOUT',
          message: error.message,
        });
      }
      return new BadGatewayException({
        code: 'BILLER_UNAVAILABLE',
        message: error.message,
      });
    }
    return error instanceof HttpException
      ? error
      : new BadGatewayException({ code: 'BILLER_UNAVAILABLE', message: 'Biller call failed.' });
  }

  // ------------------------------------------------------------------- pay

  async payBill(
    request: PayRequestDto,
    idempotencyKey: string | undefined,
    actor: ActorContext,
  ): Promise<PaymentView> {
    const key = requireIdempotencyKey(idempotencyKey);
    const now = this.now();
    const decision = await this.idempotency.claim({
      actorType: actor.actorType,
      actorId: actor.actorId,
      endpoint: PAY_COMMAND_ENDPOINT,
      key,
      hash: payloadHash({
        actorType: actor.actorType,
        actorId: actor.actorId,
        endpoint: PAY_COMMAND_ENDPOINT,
        quoteId: request.quoteId,
        billerFields: request.billerFields,
      }),
      now,
      retentionUntil: this.retention(now),
    });

    if (decision.kind === 'REPLAY') {
      return this.replay(decision.record);
    }

    const record = decision.record;
    try {
      return await this.execute(request, actor, record);
    } catch (error) {
      // A 409 can mean another request with the same key is still running: the
      // winner owns the stored response. Leaving the row IN_FLIGHT lets the
      // next retry resume instead of replaying a loser's conflict forever.
      if (error instanceof HttpException && error.getStatus() < 500 && error.getStatus() !== 409) {
        await this.idempotency.complete(record, {
          status: error.getStatus(),
          body: this.problemBody(error),
          paymentRef: record.paymentRef ?? undefined,
        });
      }
      throw error;
    }
  }

  private async execute(
    request: PayRequestDto,
    actor: ActorContext,
    record: IdempotencyRecord,
  ): Promise<PaymentView> {
    const quote = await this.quotes.findById(request.quoteId);
    if (!quote) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Quote not found.' });
    }

    if (quote.consumedAt) {
      const existing = await this.payments.findByQuoteId(quote.quoteId);
      if (!existing) {
        throw new ConflictException({
          code: 'STATE_CONFLICT',
          message: 'This quote was already used.',
        });
      }
      return this.resume(existing, actor, record, request);
    }

    const now = this.now();
    if (quote.expiresAt.getTime() <= now.getTime()) {
      throw new UnprocessableEntityException({
        code: 'QUOTE_EXPIRED',
        message: 'The quote expired; re-quote with explicit confirmation.',
      });
    }
    if (quote.customerId !== actor.actorId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'This quote belongs to another actor.',
      });
    }

    const customerId = actor.actorType === 'AGENT' ? request.customerId : quote.customerId;
    if (!customerId) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'customerId is required for an agent-assisted payment.',
      });
    }

    const amount = Money.from(quote.amountEgp.toFixed(2));
    this.assertBillAmount(amount);

    const descriptor = await this.requireService(quote.billerServiceId);
    const walletId = await this.wallets.walletFor(customerId);
    const paymentRef = this.references.next(now);

    const payment = await this.transactions.open({
      quoteId: quote.quoteId,
      actor,
      idempotency: record,
      now,
      payment: {
        paymentRef,
        customerId,
        agentId: actor.actorType === 'AGENT' ? actor.actorId : null,
        walletId,
        quoteId: quote.quoteId,
        billerId: descriptor.billerId,
        serviceId: descriptor.serviceId,
        amountEgp: quote.amountEgp.toFixed(2),
        feeEgp: quote.feeEgp.toFixed(2),
        totalEgp: quote.totalEgp.toFixed(2),
        currency: quote.currency,
        state: 'INITIATED',
        stateVersion: 0,
        actorType: this.paymentActorType(actor),
        actorId: actor.actorId,
        rejectionReason: null,
      },
    });

    return this.afterInitiated(payment, descriptor, actor, record, request.billerFields);
  }

  /** Resumes an in-flight request without a second effect. */
  private async resume(
    payment: Payment,
    actor: ActorContext,
    record: IdempotencyRecord,
    request: PayRequestDto,
  ): Promise<PaymentView> {
    // A consumed quote can be named by another actor's request; never let it
    // read or continue a payment it does not own.
    if (payment.actorId !== actor.actorId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'This payment belongs to another actor.',
      });
    }
    if (payment.state === 'INITIATED') {
      return this.afterInitiated(
        payment,
        await this.requireService(payment.serviceId),
        actor,
        record,
        request.billerFields,
      );
    }
    if (payment.state === 'FUNDSHELD') {
      return this.dispatch(
        payment,
        await this.requireService(payment.serviceId),
        actor,
        record,
        request.billerFields,
      );
    }
    if (
      payment.state === 'SENTTOBILLER' &&
      (await this.sagas.exists('payment_settle', payment.paymentRef))
    ) {
      // The biller had succeeded and the settle saga was started, but the T5
      // commit may have been lost. `runSettle` finds the stored ack and the
      // transition finishes the payment once.
      return this.completePayment(payment, actor, record);
    }
    return this.finishFromCurrent(payment, record);
  }

  private async afterInitiated(
    payment: Payment,
    descriptor: BillerServiceDescriptor,
    actor: ActorContext,
    record: IdempotencyRecord,
    fields: FieldValue[],
  ): Promise<PaymentView> {
    try {
      await this.blocks.assertNotBlocked({
        subjectType: 'CUSTOMER',
        subjectId: payment.customerId,
        attemptId: payment.paymentRef,
      });
      if (actor.actorType === 'AGENT') {
        await this.blocks.assertNotBlocked({
          subjectType: 'AGENT',
          subjectId: actor.actorId,
          attemptId: payment.paymentRef,
        });
      }

      const decision = await this.fraud.check({
        customerId: payment.customerId,
        walletId: payment.walletId,
        billerId: payment.billerId,
        amountEgp: payment.totalEgp.toFixed(2),
        attemptId: payment.paymentRef,
        occurredAt: this.now(),
      });
      if (!decision.allowed) {
        throw new UnprocessableEntityException({
          code: decision.reasonCode ?? 'PAYMENT_LIMIT_EXCEEDED',
          message: decision.reason ?? 'The payment was rejected by a risk check.',
        });
      }
    } catch (error) {
      if (error instanceof HttpException) {
        const body = this.problemBody(error);
        await this.reject(payment, actor, body, record);
      }
      throw error;
    }

    const hold = await this.runHold(payment);
    if (!hold.held) {
      const body = {
        code: hold.reason === 'INSUFFICIENT_FUNDS' ? 'INSUFFICIENT_FUNDS' : 'ACCOUNT_BLOCKED',
        message:
          hold.reason === 'INSUFFICIENT_FUNDS'
            ? 'Available balance is below the quoted total.'
            : 'The hold could not be placed.',
      };
      await this.reject(payment, actor, body, record);
      throw new UnprocessableEntityException(body);
    }

    const held = await this.transactions.transition({
      payment,
      event: 'CHECKS_PASSED',
      actor,
      auditAction: 'PAYMENT_FUNDS_HELD',
      outboxEventType: 'payment.funds_held',
      outboxPayload: { paymentRef: payment.paymentRef },
      now: this.now(),
    });

    return this.dispatch(held, descriptor, actor, record, fields);
  }

  private async dispatch(
    payment: Payment,
    descriptor: BillerServiceDescriptor,
    actor: ActorContext,
    record: IdempotencyRecord,
    fields: FieldValue[],
  ): Promise<PaymentView> {
    // T19 is legal only from FundsHeld and only when the adapter proves that
    // nothing was sent. Once T4 commits the payment must go through the biller.
    try {
      await this.biller.assertDispatchable(descriptor);
    } catch (error) {
      if (error instanceof BillerIntegrationError && error.kind === 'NOT_DISPATCHED') {
        if (await this.runRelease(payment)) {
          return this.abortBeforeDispatch(payment, actor, record);
        }
        return this.finishFromCurrent(payment, record);
      }
      throw this.billerError(error);
    }

    const sent = await this.transactions.transition({
      payment,
      event: 'ADAPTER_DISPATCHED',
      actor,
      auditAction: 'PAYMENT_DISPATCHED',
      outboxEventType: 'payment.sent_to_biller',
      outboxPayload: { paymentRef: payment.paymentRef },
      now: this.now(),
    });

    let result;
    try {
      result = await this.biller.pay({
        paymentRef: payment.paymentRef,
        billerId: descriptor.billerId,
        serviceId: descriptor.serviceId,
        amountEgp: payment.amountEgp.toFixed(2),
        fields,
      });
    } catch (error) {
      if (error instanceof BillerIntegrationError && error.kind === 'TIMEOUT') {
        return this.markUnknown(sent, actor, record);
      }
      // A transport failure after dispatch is ambiguous: never release on
      // silence. Keep the hold and let re-query/reconciliation decide.
      return this.markUnknown(sent, actor, record);
    }

    if (descriptor.batchOnly) {
      return result.outcome === 'REFUSED'
        ? this.failAfterRefusal(sent, actor, record)
        : this.markPendingBatch(sent, actor, record);
    }

    switch (result.outcome) {
      case 'SUCCESS':
        return this.completePayment(sent, actor, record);
      case 'REFUSED':
        return this.failAfterRefusal(sent, actor, record);
      case 'PENDING':
        await this.scheduleRetry(sent, 'TIMEOUT_REQUERY', 1, 'awaiting biller confirmation');
        return this.finishFromCurrent(sent, record);
    }
  }

  // -------------------------------------------------------------- outcomes

  private async completePayment(
    payment: Payment,
    actor: ActorContext,
    record: IdempotencyRecord,
  ): Promise<PaymentView> {
    if (!(await this.runSettle(payment))) {
      await this.scheduleRetry(payment, 'TIMEOUT_REQUERY', 1, 'settle not acknowledged');
      return this.finishFromCurrent(payment, record);
    }

    const now = this.now();
    const completed = await this.transactions.transition({
      payment,
      event: 'SUCCESS_CONFIRMED',
      actor,
      auditAction: 'PAYMENT_COMPLETED',
      outboxEventType: 'payment.completed',
      outboxPayload: { paymentRef: payment.paymentRef },
      now,
      data: {
        completedAt: now,
        refundDeadline: this.calendar.plusDays(now, 30),
      },
      withinTransaction: async (transaction, updated) => {
        await this.accrueCommission(transaction, updated, actor, now);
        await this.idempotency.complete(
          record,
          {
            status: 201,
            body: { ...toPaymentView(updated) },
            paymentRef: updated.paymentRef,
          },
          transaction,
        );
      },
    });
    return toPaymentView(completed);
  }

  private async failAfterRefusal(
    payment: Payment,
    actor: ActorContext,
    record: IdempotencyRecord,
  ): Promise<PaymentView> {
    if (!(await this.runRelease(payment))) {
      await this.scheduleRetry(payment, 'TIMEOUT_REQUERY', 1, 'release not acknowledged');
      return this.finishFromCurrent(payment, record);
    }

    const now = this.now();
    const failed = await this.transactions.transition({
      payment,
      event: 'EXPLICIT_REFUSAL',
      actor,
      auditAction: 'PAYMENT_FAILED',
      reason: 'biller refused the payment',
      outboxEventType: 'payment.failed',
      outboxPayload: { paymentRef: payment.paymentRef },
      now,
      data: { completedAt: now },
      withinTransaction: async (transaction, updated) => {
        await this.recordHoldRelease(transaction, updated, now);
        await this.idempotency.complete(
          record,
          {
            status: 201,
            body: { ...toPaymentView(updated) },
            paymentRef: updated.paymentRef,
          },
          transaction,
        );
      },
    });
    return toPaymentView(failed);
  }

  private async abortBeforeDispatch(
    payment: Payment,
    actor: ActorContext,
    record: IdempotencyRecord,
  ): Promise<PaymentView> {
    const now = this.now();
    const failed = await this.transactions.transition({
      payment,
      event: 'DISPATCH_ABORTED',
      actor,
      auditAction: 'PAYMENT_DISPATCH_ABORTED',
      reason: 'dispatch aborted before send',
      outboxEventType: 'payment.failed',
      outboxPayload: { paymentRef: payment.paymentRef },
      now,
      data: { completedAt: now },
      withinTransaction: async (transaction, updated) => {
        await this.recordHoldRelease(transaction, updated, now);
        await this.idempotency.complete(
          record,
          {
            status: 201,
            body: { ...toPaymentView(updated) },
            paymentRef: updated.paymentRef,
          },
          transaction,
        );
      },
    });
    return toPaymentView(failed);
  }

  private async markUnknown(
    payment: Payment,
    actor: ActorContext,
    record: IdempotencyRecord,
  ): Promise<PaymentView> {
    const retry = this.retryPolicy.schedule('TIMEOUT_REQUERY', 1, this.now());
    const unknown = await this.transactions.transition({
      payment,
      event: 'TIMEOUT',
      actor,
      auditAction: 'PAYMENT_UNKNOWN',
      reason: 'no authoritative biller answer',
      outboxEventType: 'payment.unknown',
      outboxPayload: { paymentRef: payment.paymentRef },
      now: this.now(),
      withinTransaction: async (transaction, updated) => {
        await this.retries.create(
          {
            paymentRef: updated.paymentRef,
            retryKind: 'TIMEOUT_REQUERY',
            attemptNo: retry.attemptNo,
            maxAttempts: retry.maxAttempts,
            nextDueAt: retry.nextDueAt,
            status: 'PENDING',
            lastResult: 'timeout',
          },
          transaction,
        );
        await this.idempotency.complete(
          record,
          {
            status: 201,
            body: { ...toPaymentView(updated) },
            paymentRef: updated.paymentRef,
          },
          transaction,
        );
      },
    });
    return toPaymentView(unknown);
  }

  private async markPendingBatch(
    payment: Payment,
    actor: ActorContext,
    record: IdempotencyRecord,
  ): Promise<PaymentView> {
    const retry = this.retryPolicy.schedule('BATCH_RESULT', 1, this.now());
    const pending = await this.transactions.transition({
      payment,
      event: 'NETCO_ENQUEUED',
      actor,
      auditAction: 'PAYMENT_PENDING_BATCH',
      outboxEventType: 'payment.pending_batch',
      outboxPayload: { paymentRef: payment.paymentRef },
      now: this.now(),
      withinTransaction: async (transaction, updated) => {
        await this.retries.create(
          {
            paymentRef: updated.paymentRef,
            retryKind: 'BATCH_RESULT',
            attemptNo: retry.attemptNo,
            maxAttempts: retry.maxAttempts,
            nextDueAt: retry.nextDueAt,
            status: 'PENDING',
            lastResult: 'queued for batch',
          },
          transaction,
        );
        await this.idempotency.complete(
          record,
          {
            status: 201,
            body: { ...toPaymentView(updated) },
            paymentRef: updated.paymentRef,
          },
          transaction,
        );
      },
    });
    return toPaymentView(pending);
  }

  private async reject(
    payment: Payment,
    actor: ActorContext,
    body: Record<string, unknown>,
    record: IdempotencyRecord,
  ): Promise<void> {
    const reason = String(body.code ?? 'PAYMENT_REJECTED').slice(0, 255);
    await this.transactions.transition({
      payment,
      event: 'CHECKS_FAILED',
      actor,
      auditAction: 'PAYMENT_REJECTED',
      reason,
      outboxEventType: 'payment.rejected',
      outboxPayload: { paymentRef: payment.paymentRef, code: reason },
      now: this.now(),
      data: { rejectionReason: reason },
      withinTransaction: (transaction, updated) =>
        this.idempotency.complete(
          record,
          {
            status: 422,
            body,
            paymentRef: updated.paymentRef,
          },
          transaction,
        ),
    });
  }

  private async finishFromCurrent(
    payment: Payment,
    record: IdempotencyRecord,
  ): Promise<PaymentView> {
    if (payment.state === 'REJECTED') {
      const body = {
        code: payment.rejectionReason ?? 'PAYMENT_REJECTED',
        message: 'The payment was rejected.',
      };
      await this.idempotency.complete(record, {
        status: 422,
        body,
        paymentRef: payment.paymentRef,
      });
      throw new UnprocessableEntityException(body);
    }

    const view = toPaymentView(payment);
    await this.idempotency.complete(record, {
      status: 201,
      body: { ...view },
      paymentRef: payment.paymentRef,
    });
    return view;
  }

  // ---------------------------------------------------------------- sagas

  private async runHold(payment: Payment): Promise<{ held: boolean; reason?: string }> {
    const saga = await this.sagas.run({
      sagaType: 'payment_hold',
      paymentRef: payment.paymentRef,
      steps: [this.holdStep(payment)],
    });

    if (saga.status === 'COMPLETED') {
      return { held: true };
    }
    if (saga.status === 'UNKNOWN') {
      const acknowledgement = await this.ledger.readStep(saga.sagaId, 'hold_funds');
      if (acknowledgement?.status === 'DONE') {
        await this.sagas.markCompleted('payment_hold', payment.paymentRef);
        return { held: true };
      }
      await this.sagas.markCompensated('payment_hold', payment.paymentRef);
      return { held: false, reason: 'S2_UNAVAILABLE' };
    }
    return { held: false, reason: 'INSUFFICIENT_FUNDS' };
  }

  private holdStep(payment: Payment): SagaStepHandler {
    return {
      step: 'hold_funds',
      compensation: 'release_hold',
      execute: async ({ sagaId, step }) => {
        const result = await this.ledger.holdFunds(
          this.ledgerCommand(sagaId, step, payment, { amountEgp: payment.totalEgp.toFixed(2) }),
        );
        if (result.status === 'DONE') return 'DONE';
        if (result.status === 'UNKNOWN') return 'UNKNOWN';
        throw new HoldRefusedError(result.reason ?? 'INSUFFICIENT_FUNDS');
      },
      compensate: async ({ sagaId, step }) => {
        await this.ledger.releaseHold(this.ledgerCommand(sagaId, step, payment));
      },
    };
  }

  private async runSettle(payment: Payment): Promise<boolean> {
    const saga = await this.sagas.run({
      sagaType: 'payment_settle',
      paymentRef: payment.paymentRef,
      steps: [this.settleStep(payment)],
    });

    if (saga.status === 'COMPLETED') {
      return true;
    }
    if (saga.status === 'UNKNOWN') {
      const acknowledgement = await this.ledger.readStep(saga.sagaId, 'settle_funds');
      if (acknowledgement?.status === 'DONE') {
        await this.sagas.markCompleted('payment_settle', payment.paymentRef);
        return true;
      }
    }
    return false;
  }

  private settleStep(payment: Payment): SagaStepHandler {
    return {
      step: 'settle_funds',
      compensation: 'reverse_settle',
      execute: async ({ sagaId, step }) => {
        const result = await this.ledger.settleHold(
          this.ledgerCommand(sagaId, step, payment, {
            feeEgp: payment.feeEgp.toFixed(2),
            commissionEgp: payment.agentId
              ? (
                  await this.fees.calculateCommission(
                    Money.from(payment.feeEgp.toFixed(2)),
                    payment.agentId,
                  )
                ).amount
              : '0.00',
          }),
        );
        if (result.status === 'DONE') return 'DONE';
        if (result.status === 'UNKNOWN') return 'UNKNOWN';
        throw new Error(result.reason ?? 'S2 refused settlement');
      },
      compensate: async ({ sagaId, step }) => {
        await this.ledger.reverseSettle(this.ledgerCommand(sagaId, step, payment));
      },
    };
  }

  private async runRelease(payment: Payment): Promise<boolean> {
    const saga = await this.sagas.run({
      sagaType: 'payment_release',
      paymentRef: payment.paymentRef,
      steps: [this.releaseStep(payment)],
    });

    if (saga.status === 'COMPLETED') {
      return true;
    }
    if (saga.status === 'UNKNOWN') {
      const acknowledgement = await this.ledger.readStep(saga.sagaId, 'release_hold');
      if (acknowledgement?.status === 'DONE') {
        await this.sagas.markCompleted('payment_release', payment.paymentRef);
        return true;
      }
    }
    return false;
  }

  private releaseStep(payment: Payment): SagaStepHandler {
    return {
      step: 'release_hold',
      execute: async ({ sagaId, step }) => {
        const result = await this.ledger.releaseHold(this.ledgerCommand(sagaId, step, payment));
        if (result.status === 'DONE') return 'DONE';
        if (result.status === 'UNKNOWN') return 'UNKNOWN';
        throw new Error(result.reason ?? 'S2 refused release');
      },
      compensate: async () => undefined,
    };
  }

  private ledgerCommand(
    sagaId: string,
    step: string,
    payment: Payment,
    extra: Partial<LedgerStepCommand> = {},
  ): LedgerStepCommand {
    return {
      sagaId,
      step,
      paymentRef: payment.paymentRef,
      walletId: payment.walletId,
      businessDate: this.calendar.businessDate(this.now()),
      ...extra,
    };
  }

  // ----------------------------------------------------------- persistence

  private async accrueCommission(
    transaction: import('./unit-of-work.port').PaymentTransaction,
    payment: Payment,
    _actor: ActorContext,
    now: Date,
  ): Promise<void> {
    if (!payment.agentId) return;
    const fee = Money.from(payment.feeEgp.toFixed(2));
    const amount = await this.fees.calculateCommission(fee, payment.agentId);
    await this.commissions.create(
      {
        paymentRef: payment.paymentRef,
        agentId: payment.agentId,
        baseFeeEgp: fee.amount,
        rateBps: 4000,
        amountEgp: amount.amount,
        status: 'ACCRUED',
        accruedAt: now,
      },
      transaction,
    );
  }

  private async recordHoldRelease(
    transaction: import('./unit-of-work.port').PaymentTransaction,
    payment: Payment,
    now: Date,
  ): Promise<void> {
    await this.refunds.create(
      {
        paymentRef: payment.paymentRef,
        refundType: 'HOLD_RELEASE',
        principalEgp: payment.amountEgp.toFixed(2),
        feeEgp: payment.feeEgp.toFixed(2),
        commissionEgp: '0.00',
        status: 'POSTED',
        reason: 'hold released after biller refusal or dispatch abort',
        createdAt: now,
      },
      transaction,
    );
  }

  private async scheduleRetry(
    payment: Payment,
    kind: 'TIMEOUT_REQUERY' | 'BATCH_RESULT',
    attemptNo: number,
    lastResult: string,
  ): Promise<void> {
    const schedule = this.retryPolicy.schedule(kind, attemptNo, this.now());
    await this.retries.create({
      paymentRef: payment.paymentRef,
      retryKind: kind,
      attemptNo: schedule.attemptNo,
      maxAttempts: schedule.maxAttempts,
      nextDueAt: schedule.nextDueAt,
      status: 'PENDING',
      lastResult,
    });
  }

  private async requireService(serviceId: string): Promise<BillerServiceDescriptor> {
    const descriptor = await this.catalog.getServiceById(serviceId);
    if (!descriptor) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Biller service for this quote no longer exists.',
      });
    }
    return descriptor;
  }

  // ---------------------------------------------------------------- helpers

  private assertBillAmount(amount: Money): void {
    const value = minor(amount);
    if (value < MIN_BILL_MINOR || value > MAX_BILL_MINOR) {
      throw new UnprocessableEntityException({
        code: 'AMOUNT_OUT_OF_RANGE',
        message: 'The bill amount must be between 5.00 and 10,000.00 EGP.',
      });
    }
  }

  private paymentActorType(actor: ActorContext): PaymentActorType {
    switch (actor.actorType) {
      case 'CUSTOMER':
        return 'CUSTOMER';
      case 'AGENT':
        return 'AGENT';
      default:
        return 'SYSTEM';
    }
  }

  private toQuoteView(quote: Quote, billerId: string, serviceId: string): QuoteView {
    return {
      quoteId: quote.quoteId,
      billerId,
      serviceId,
      amountEgp: quote.amountEgp.toFixed(2),
      feeEgp: quote.feeEgp.toFixed(2),
      totalEgp: quote.totalEgp.toFixed(2),
      currency: quote.currency,
      feeRuleVersion: quote.feeRuleVersion,
      promotionId: quote.promotionId,
      createdAt: quote.createdAt.toISOString(),
      expiresAt: quote.expiresAt.toISOString(),
    };
  }

  private replay(record: IdempotencyRecord): PaymentView {
    const status = record.responseStatus ?? 500;
    const snapshot = record.responseSnapshot;
    if (status >= 400) {
      throw new HttpException(
        (snapshot ?? { code: 'INTERNAL_ERROR' }) as Record<string, unknown>,
        status,
      );
    }
    return snapshot as unknown as PaymentView;
  }

  private problemBody(error: HttpException): Record<string, unknown> {
    const response = error.getResponse();
    return typeof response === 'string' ? { message: response } : { ...(response as object) };
  }

  private retention(now: Date): Date {
    const retention = new Date(now);
    retention.setUTCFullYear(retention.getUTCFullYear() + 7);
    return retention;
  }

  // ------------------------------------------------------- untouched routes

  searchPayments(query: PaymentSearchQueryDto, actor: ActorContext): Promise<PaymentPage> {
    return this.search.search(query, actor);
  }

  getPayment(paymentRef: string, actor: ActorContext): Promise<PaymentDetail> {
    return this.search.getDetail(paymentRef, actor);
  }

  getPaymentHistory(paymentRef: string, actor: ActorContext): Promise<PaymentHistoryView> {
    return this.search.getHistory(paymentRef, actor);
  }

  async resolveUnknownPayment(_paymentRef: string, _request: unknown): Promise<never> {
    throw new NotImplementedException('payments.resolveUnknown');
  }

  async requestRefund(
    paymentRef: string,
    request: RefundRequestCommandDto,
    idempotencyKey: string | undefined,
    actor: ActorContext,
  ): Promise<RefundRequestResult> {
    const key = requireIdempotencyKey(idempotencyKey);
    const payment = await this.requireOwnedPayment(paymentRef, actor);
    const now = this.now();
    const decision = await this.idempotency.claim({
      actorType: actor.actorType,
      actorId: actor.actorId,
      endpoint: REFUND_REQUEST_ENDPOINT,
      key,
      hash: payloadHash({
        actorType: actor.actorType,
        actorId: actor.actorId,
        endpoint: REFUND_REQUEST_ENDPOINT,
        paymentRef,
        reason: request.reason,
      }),
      now,
      retentionUntil: this.retention(now),
    });

    if (decision.kind === 'REPLAY') {
      return this.replayStored<RefundRequestResult>(decision.record);
    }
    if (!decision.claimed) {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'An identical refund request is still in flight.',
      });
    }

    const record = decision.record;
    const [open, refundRecords] = await Promise.all([
      this.refundRequests.findOpenByPayment(paymentRef),
      this.refunds.findByPayment(paymentRef),
    ]);
    const holdReleasePosted = refundRecords.some(
      (row) => row.refundType === 'HOLD_RELEASE' && row.status === 'POSTED',
    );
    const eligibility = refundEligibility({
      payment,
      now,
      hasOpenRequest: open !== null,
      holdReleasePosted,
    });

    switch (eligibility.kind) {
      case 'ELIGIBLE': {
        const priorState = payment.state;
        const refundDeadline = payment.refundDeadline!;
        let created = null as Awaited<ReturnType<RefundRequestRepository['create']>> | null;
        try {
          await this.transactions.transition({
            payment,
            event: 'REFUND_REQUESTED',
            actor,
            auditAction: 'REFUND_REQUESTED',
            reason: request.reason,
            outboxEventType: 'refund.requested',
            outboxPayload: { paymentRef, customerId: payment.customerId },
            now,
            withinTransaction: async (transaction) => {
              created = await this.refundRequests.create(
                {
                  paymentRef,
                  requestedByCustomerId: payment.customerId,
                  priorState,
                  refundDeadline,
                  reason: request.reason.slice(0, 255),
                  status: 'REQUESTED',
                  requestedAt: now,
                },
                transaction,
              );
              await this.idempotency.complete(
                record,
                {
                  status: 201,
                  body: { ...toRefundRequestView(created) },
                  paymentRef,
                },
                transaction,
              );
            },
          });
        } catch (error) {
          // A lost CAS is definitive: the request never committed. Storing the
          // 409 keeps the key replayable instead of in flight forever.
          if (error instanceof ConflictException) {
            await this.idempotency.complete(record, {
              status: 409,
              body: this.problemBody(error),
              paymentRef,
            });
          }
          throw error;
        }
        return toRefundRequestView(created!);
      }
      case 'NOTHING_TO_REFUND': {
        const body: RefundNoOpView = {
          paymentRef,
          status: 'REJECTED',
          reasonCode: 'HOLD_ALREADY_RELEASED',
          priorState: payment.state,
          refundDeadline: payment.refundDeadline?.toISOString() ?? null,
        };
        await this.unitOfWork.run(async (transaction) => {
          await this.audit.record(
            {
              actorType: actor.actorType,
              actorId: actor.actorId,
              actorLabel: actor.actorType,
              action: 'REFUND_NO_OP',
              entityType: 'Payment',
              entityId: paymentRef,
              paymentRef,
              reason: 'hold already released; nothing to refund',
              occurredAt: now,
            },
            transaction,
          );
          await this.idempotency.complete(
            record,
            { status: 200, body: { ...body }, paymentRef },
            transaction,
          );
        });
        return body;
      }
      case 'ALREADY_OPEN':
        return this.failRefund(record, 409, {
          code: 'REFUND_ALREADY_OPEN',
          message: 'A refund request for this payment is already open.',
        });
      case 'WINDOW_CLOSED':
        return this.failRefund(record, 422, {
          code: 'REFUND_WINDOW_CLOSED',
          message: 'The refund window for this payment has closed.',
        });
      case 'NOT_SETTLED':
      case 'NOT_REFUNDABLE':
        return this.failRefund(record, 422, {
          code: 'REFUND_NOT_ALLOWED',
          message: 'Only a completed payment inside its refund window is refundable.',
        });
    }
  }

  async approveRefund(
    refundRequestId: string,
    request: RefundDecisionCommandDto,
    idempotencyKey: string | undefined,
    actor: ActorContext,
  ): Promise<RefundRequestView> {
    this.requireSupport(actor);
    const key = requireIdempotencyKey(idempotencyKey);
    const now = this.now();
    const decision = await this.idempotency.claim({
      actorType: actor.actorType,
      actorId: actor.actorId,
      endpoint: REFUND_APPROVE_ENDPOINT,
      key,
      hash: payloadHash({
        actorType: actor.actorType,
        actorId: actor.actorId,
        endpoint: REFUND_APPROVE_ENDPOINT,
        refundRequestId,
        reason: request.reason,
      }),
      now,
      retentionUntil: this.retention(now),
    });

    if (decision.kind === 'REPLAY') {
      return this.replayStored<RefundRequestView>(decision.record);
    }

    const record = decision.record;
    const refundRequest = await this.refundRequests.findById(refundRequestId);
    if (!refundRequest) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Refund request not found.' });
    }
    const payment = await this.payments.findByRef(refundRequest.paymentRef);
    if (!payment) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
    }
    if (refundRequest.status !== 'REQUESTED') {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'The refund request was already decided.',
      });
    }

    // Refuse before the marker and the credit when the commission cannot be
    // reversed, or when the payment is no longer awaiting a decision.
    await this.completion.assertCreditable(refundRequestId);

    if (decision.claimed) {
      const marked = await this.refundRequests.markApproval(
        refundRequestId,
        record.idempotencyId,
        actor.actorId,
      );
      if (!marked) {
        const current = await this.refundRequests.findById(refundRequestId);
        if (current?.approvalId !== record.idempotencyId) {
          throw new ConflictException({
            code: 'STATE_CONFLICT',
            message: 'Another approval is already in progress for this refund request.',
          });
        }
      }
    } else if (refundRequest.approvalId !== record.idempotencyId) {
      // An in-flight duplicate may resume only the approval it owns.
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'An identical approval is still in flight.',
      });
    }

    let credit: RefundCredit;
    try {
      credit = await this.creditRefund(refundRequestId, payment);
    } catch {
      throw new ServiceUnavailableException({
        code: 'REFUND_CREDIT_UNKNOWN',
        message: 'The refund credit is not confirmed; retry with the same request.',
      });
    }

    const view = await this.completion
      .completeAfterCredit({
        refundRequestId,
        ledgerTransactionId: credit.ledgerTransactionId,
        actor,
        now,
      })
      .catch(async (error: unknown) => {
        // Recovery may have won the T17 race; the stored response is the truth.
        if (error instanceof ConflictException) {
          const stored = await this.idempotency.findById(record.idempotencyId);
          if (stored?.status === 'COMPLETED') {
            return this.replayStored<RefundRequestView>(stored);
          }
        }
        throw error;
      });
    if (!view) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Refund request not found.' });
    }
    return view;
  }

  async rejectRefund(
    refundRequestId: string,
    request: RefundDecisionCommandDto,
    idempotencyKey: string | undefined,
    actor: ActorContext,
  ): Promise<RefundRequestView> {
    this.requireSupport(actor);
    const key = requireIdempotencyKey(idempotencyKey);
    const now = this.now();
    const decision = await this.idempotency.claim({
      actorType: actor.actorType,
      actorId: actor.actorId,
      endpoint: REFUND_REJECT_ENDPOINT,
      key,
      hash: payloadHash({
        actorType: actor.actorType,
        actorId: actor.actorId,
        endpoint: REFUND_REJECT_ENDPOINT,
        refundRequestId,
        reason: request.reason,
      }),
      now,
      retentionUntil: this.retention(now),
    });

    if (decision.kind === 'REPLAY') {
      return this.replayStored<RefundRequestView>(decision.record);
    }
    if (!decision.claimed) {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'An identical decision is still in flight.',
      });
    }

    const record = decision.record;
    const refundRequest = await this.refundRequests.findById(refundRequestId);
    if (!refundRequest) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Refund request not found.' });
    }
    const payment = await this.payments.findByRef(refundRequest.paymentRef);
    if (!payment) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
    }
    if (refundRequest.status !== 'REQUESTED') {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'The refund request was already decided.',
      });
    }
    if (refundRequest.approvalId) {
      // A credit may already be posted; rejecting now would strand the money.
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'An approval is already in progress for this refund request.',
      });
    }

    let decided = null as Awaited<ReturnType<RefundRequestRepository['reject']>>;
    await this.transactions.transition({
      payment,
      event: 'REFUND_REJECTED',
      actor,
      auditAction: 'REFUND_REJECTED',
      reason: request.reason,
      outboxEventType: 'refund.rejected',
      outboxPayload: { paymentRef: payment.paymentRef, refundRequestId },
      now,
      withinTransaction: async (transaction) => {
        decided = await this.refundRequests.reject(
          refundRequestId,
          record.idempotencyId,
          now,
          transaction,
        );
        if (!decided) {
          throw new ConflictException({
            code: 'STATE_CONFLICT',
            message: 'The refund request was already decided.',
          });
        }
        await this.idempotency.complete(
          record,
          {
            status: 200,
            body: { ...toRefundRequestView(decided) },
            paymentRef: payment.paymentRef,
          },
          transaction,
        );
      },
    });

    return toRefundRequestView(decided!);
  }

  /** Credits S2 through one saga step keyed by the refund request id. */
  private async creditRefund(refundRequestId: string, payment: Payment): Promise<RefundCredit> {
    const saga = await this.sagaRows.start('refund', refundRequestId, REFUND_SAGA_STEPS);
    await this.sagaRows.startStep(saga.sagaId, 'credit_wallet');
    try {
      const credit = await this.refundResume.credit({
        refundRequestId,
        paymentRef: payment.paymentRef,
        attempts: 0,
      });
      await this.sagaRows.completeStep(saga.sagaId, 'credit_wallet');
      await this.sagaRows.setStatus(saga.sagaId, 'COMPLETED');
      return credit;
    } catch (error) {
      await this.sagaRows.setStatus(saga.sagaId, 'UNKNOWN');
      throw error;
    }
  }

  private async requireOwnedPayment(paymentRef: string, actor: ActorContext): Promise<Payment> {
    const payment = await this.payments.findByRef(paymentRef);
    if (!payment) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
    }
    if (actor.actorType === 'CUSTOMER' && payment.customerId === actor.actorId) {
      return payment;
    }
    if (actor.actorType === 'AGENT' && payment.agentId === actor.actorId) {
      return payment;
    }
    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: 'This payment does not belong to the caller.',
    });
  }

  private requireSupport(actor: ActorContext): void {
    if (!isSupport(actor)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only support may decide refunds.',
      });
    }
  }

  private async failRefund(
    record: IdempotencyRecord,
    status: number,
    body: Record<string, unknown>,
  ): Promise<never> {
    await this.idempotency.complete(record, { status, body });
    throw status === 409 ? new ConflictException(body) : new UnprocessableEntityException(body);
  }

  private replayStored<T>(record: IdempotencyRecord): T {
    const status = record.responseStatus ?? 500;
    const snapshot = record.responseSnapshot;
    if (status >= 400) {
      throw new HttpException(
        (snapshot ?? { code: 'INTERNAL_ERROR' }) as Record<string, unknown>,
        status,
      );
    }
    return snapshot as T;
  }
}
