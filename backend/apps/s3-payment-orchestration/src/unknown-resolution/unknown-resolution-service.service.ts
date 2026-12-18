import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { IdempotencyRecord, Payment, PaymentRetry } from '@prisma/client';
import { BusinessCalendar } from '../payments/business-calendar.service';
import { EscalationService } from '../payments/escalation-service.service';
import { IdempotencyStore, requireIdempotencyKey } from '../payments/idempotency-store.service';
import { PaymentFundsService } from '../payments/payment-funds.service';
import { PaymentTransactionManager } from '../payments/payment-transaction-manager.service';
import { PaymentsService } from '../payments/payments.service';
import { isSupport } from '../payments/domain/payment-access';
import { payloadHash } from '../payments/domain/payload-hash';
import type { ResolveUnknownRequestDto } from '../payments/dto/payments.dto';
import type { ActorContext } from '../payments/ports/actor-context.port';
import { toPaymentView, type PaymentView } from '../payments/domain/payment-view';
import { BillerCatalogPort } from '../payments/ports/biller-catalog-port.port';
import {
  BillerIntegrationError,
  type BillerPaymentResult,
} from '../payments/ports/biller-integration-port.port';
import { PaymentQueryPort } from '../payments/ports/payment-query-port.port';
import { PaymentResultPort } from '../payments/ports/payment-result-port.port';
import { PaymentRepository } from '../payments/repositories/payment.repository';
import { PaymentRetryRepository } from '../payments/repositories/payment-retry.repository';
import { RetryPolicy } from '../payments/retry-policy.service';
import { DAY_MS, escalationDeadline, type ResolutionOutcome } from './domain/resolution-outcome';

const RESOLVE_ENDPOINT = 'POST /support/payments/{paymentRef}/resolution';

const TERMINAL = new Set(['COMPLETED', 'FAILED', 'REJECTED', 'REFUNDREQUESTED', 'REFUNDED']);

/**
 * The Unknown resolver's application rule: schedule the bounded re-queries,
 * decide one outcome per due retry, and apply it through the result port.
 * NetCo is batch-only and is never queried; silence never releases a hold.
 */
@Injectable()
export class UnknownResolutionService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly retries: PaymentRetryRepository,
    private readonly query: PaymentQueryPort,
    private readonly results: PaymentResultPort,
    private readonly escalation: EscalationService,
    private readonly policy: RetryPolicy,
    private readonly calendar: BusinessCalendar,
    private readonly catalog: BillerCatalogPort,
    private readonly transactions: PaymentTransactionManager,
    private readonly idempotency: IdempotencyStore,
    private readonly funds: PaymentFundsService,
    private readonly lifecycle: PaymentsService,
  ) {}

  /** First retry for a payment that is not final yet; an existing one wins. */
  async scheduleRequery(paymentRef: string, now = new Date()): Promise<PaymentRetry> {
    const payment = await this.requirePayment(paymentRef);
    const existing = (await this.retries.findByPayment(paymentRef)).find(
      (row) => row.status === 'PENDING',
    );
    if (existing) {
      return existing;
    }

    const descriptor = await this.catalog.getServiceById(payment.serviceId);
    const kind = descriptor?.batchOnly ? 'BATCH_RESULT' : 'TIMEOUT_REQUERY';
    const schedule = this.policy.schedule(kind, 1, now);
    return this.retries.create({
      paymentRef,
      retryKind: kind,
      attemptNo: 1,
      maxAttempts: schedule.maxAttempts,
      nextDueAt: schedule.nextDueAt,
      status: 'PENDING',
      lastResult: 'scheduled',
    });
  }

  /** Prepares the next step for one payment; no state change happens here. */
  async resolve(paymentRef: string, now = new Date()): Promise<ResolutionOutcome> {
    const payment = await this.requirePayment(paymentRef);
    const retry = await this.pendingRetry(paymentRef);
    if (!retry) {
      return { paymentRef, event: 'NONE', result: null, resolvedAt: now, retry: null };
    }

    if (TERMINAL.has(payment.state)) {
      await this.retries.complete(retry.retryId, `terminal: ${payment.state}`);
      return {
        paymentRef,
        event: 'NONE',
        result: null,
        resolvedAt: now,
        retry: await this.byId(retry.retryId),
      };
    }

    return retry.retryKind === 'BATCH_RESULT'
      ? this.resolveBatch(payment, retry, now)
      : this.resolveLive(payment, retry, now);
  }

  private async resolveLive(
    payment: Payment,
    retry: PaymentRetry,
    now: Date,
  ): Promise<ResolutionOutcome> {
    if (payment.state !== 'UNKNOWN') {
      await this.retries.complete(retry.retryId, `not unknown: ${payment.state}`);
      return {
        paymentRef: payment.paymentRef,
        event: 'NONE',
        result: null,
        resolvedAt: now,
        retry: await this.byId(retry.retryId),
      };
    }

    let result: BillerPaymentResult;
    try {
      result = await this.query.queryStatus(payment.paymentRef);
    } catch (error) {
      if (error instanceof BillerIntegrationError) {
        const advanced = await this.advanceLiveRetry(retry, now, error.kind.toLowerCase());
        return {
          paymentRef: payment.paymentRef,
          event: 'REQUERY_DUE',
          result: null,
          resolvedAt: now,
          retry: advanced,
        };
      }
      throw error;
    }

    if (result.outcome === 'PENDING') {
      return {
        paymentRef: payment.paymentRef,
        event: 'REQUERY_DUE',
        result,
        resolvedAt: now,
        retry: await this.advanceLiveRetry(retry, now, 'biller pending'),
      };
    }

    return {
      paymentRef: payment.paymentRef,
      event: result.outcome === 'SUCCESS' ? 'RESULT_SUCCESS' : 'RESULT_FAILURE',
      result,
      resolvedAt: now,
      retry,
    };
  }

  private async resolveBatch(
    payment: Payment,
    retry: PaymentRetry,
    now: Date,
  ): Promise<ResolutionOutcome> {
    const deadline = escalationDeadline('BATCH_RESULT', retry.createdAt, this.calendar);
    if (payment.state === 'PENDINGBATCH' && this.calendar.isAfter(now, deadline)) {
      // T14: support takes over; the funds stay held.
      return {
        paymentRef: payment.paymentRef,
        event: 'NO_RESULT_BY_T2',
        result: null,
        resolvedAt: now,
        retry,
      };
    }

    // NetCo never calls queryStatus: wait for the result file or the deadline.
    const nextDueAt =
      deadline.getTime() > now.getTime() ? deadline : new Date(now.getTime() + DAY_MS);
    await this.retries.advance(retry.retryId, retry.attemptNo, {
      attemptNo: retry.attemptNo + 1,
      nextDueAt,
      lastResult: 'awaiting batch result',
    });
    return {
      paymentRef: payment.paymentRef,
      event: 'REQUERY_DUE',
      result: null,
      resolvedAt: now,
      retry: await this.byId(retry.retryId),
    };
  }

  private async advanceLiveRetry(
    retry: PaymentRetry,
    now: Date,
    lastResult: string,
  ): Promise<PaymentRetry | null> {
    const nextAttempt = retry.attemptNo + 1;
    if (nextAttempt > retry.maxAttempts) {
      await this.retries.advance(retry.retryId, retry.attemptNo, {
        status: 'EXHAUSTED',
        lastResult,
      });
      await this.escalation.escalate(
        retry.paymentRef,
        escalationDeadline('TIMEOUT_REQUERY', retry.createdAt, this.calendar),
        'bounded re-queries exhausted; funds remain held',
        now,
      );
      return this.byId(retry.retryId);
    }

    const schedule = this.policy.schedule('TIMEOUT_REQUERY', nextAttempt, now);
    await this.retries.advance(retry.retryId, retry.attemptNo, {
      attemptNo: nextAttempt,
      nextDueAt: schedule.nextDueAt,
      lastResult,
    });
    return this.byId(retry.retryId);
  }

  /** Puts a row claimed by the scheduler back on the queue after a failure. */
  async rescheduleAfterFailure(retry: PaymentRetry, now = new Date()): Promise<void> {
    await this.retries.advance(retry.retryId, retry.attemptNo, {
      attemptNo: retry.attemptNo,
      nextDueAt: new Date(now.getTime() + 60_000),
      lastResult: 'worker failure',
    });
  }

  /** Applies one prepared outcome; a non-resolving outcome changes no payment. */
  async applyResult(outcome: ResolutionOutcome): Promise<PaymentView> {
    if (outcome.event === 'NO_RESULT_BY_T2' || outcome.result) {
      return this.results.applyResult({
        paymentRef: outcome.paymentRef,
        result: outcome.event === 'NO_RESULT_BY_T2' ? null : outcome.result,
        now: outcome.resolvedAt,
      });
    }
    return toPaymentView(await this.requirePayment(outcome.paymentRef));
  }

  // ------------------------------------------------------ support decision

  /**
   * S3-UNKNOWN-01: only Unknown resolves, and the ledger decides first. A
   * committed settle means Completed, a committed release means Failed, no
   * matter what the caller requested. With neither effect the requested
   * outcome runs the matching saga. An unconfirmed ledger keeps the hold.
   */
  async resolveUnknownPayment(
    paymentRef: string,
    request: ResolveUnknownRequestDto,
    idempotencyKey: string | undefined,
    actor: ActorContext,
  ): Promise<PaymentView> {
    if (!isSupport(actor)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only support may resolve an Unknown payment.',
      });
    }

    const key = idempotencyKey ? requireIdempotencyKey(idempotencyKey) : undefined;
    const now = new Date();
    let record: IdempotencyRecord | undefined;

    if (key) {
      const decision = await this.idempotency.claim({
        actorType: actor.actorType,
        actorId: actor.actorId,
        endpoint: RESOLVE_ENDPOINT,
        key,
        hash: payloadHash({
          actorType: actor.actorType,
          actorId: actor.actorId,
          endpoint: RESOLVE_ENDPOINT,
          paymentRef,
          outcome: request.outcome,
          evidence: request.evidence,
        }),
        now,
        retentionUntil: this.retention(now),
      });
      if (decision.kind === 'REPLAY') {
        return this.replayStored<PaymentView>(decision.record);
      }
      if (!decision.claimed) {
        throw new ConflictException({
          code: 'STATE_CONFLICT',
          message: 'An identical resolution is still in flight.',
        });
      }
      record = decision.record;
    }

    const payment = await this.requirePayment(paymentRef);
    if (payment.state !== 'UNKNOWN') {
      const body = {
        code: 'STATE_CONFLICT',
        message: `Only an Unknown payment can be resolved; it is ${payment.state}.`,
      };
      if (record) {
        await this.idempotency.complete(record, { status: 409, body, paymentRef });
      }
      throw new ConflictException(body);
    }

    const settleAck = await this.funds.readStep('payment_settle', paymentRef, 'settle_funds');
    const releaseAck = await this.funds.readStep('payment_release', paymentRef, 'release_hold');

    let event: 'RESULT_SUCCESS' | 'RESULT_FAILURE';
    if (settleAck?.status === 'DONE') {
      event = 'RESULT_SUCCESS';
    } else if (releaseAck?.status === 'DONE') {
      event = 'RESULT_FAILURE';
    } else if (settleAck?.status === 'UNKNOWN' || releaseAck?.status === 'UNKNOWN') {
      throw new ConflictException({
        code: 'LEDGER_UNCONFIRMED',
        message: 'The ledger has not confirmed the hold; nothing was released.',
      });
    } else if (request.outcome === 'COMPLETED') {
      if (!(await this.funds.settle(payment))) {
        await this.refuseUnconfirmed('payment_settle', paymentRef, 'settle_funds', 'settlement');
      }
      event = 'RESULT_SUCCESS';
    } else {
      if (!(await this.funds.release(payment))) {
        await this.refuseUnconfirmed('payment_release', paymentRef, 'release_hold', 'hold release');
      }
      event = 'RESULT_FAILURE';
    }

    const evidence = request.evidence;
    const reason = `resolution: ${evidence}`.slice(0, 255);

    try {
      const updated = await this.transactions.transition({
        payment,
        event,
        actor,
        auditAction: 'PAYMENT_RESOLVED',
        reason,
        outboxEventType: 'payment.resolved',
        outboxPayload: {
          paymentRef,
          requestedOutcome: request.outcome,
          resolvedState: event === 'RESULT_SUCCESS' ? 'COMPLETED' : 'FAILED',
          evidence,
        },
        now,
        data: {
          resolutionEvidence: evidence,
          completedAt: now,
          ...(event === 'RESULT_SUCCESS'
            ? { refundDeadline: this.calendar.plusDays(now, 30) }
            : {}),
        },
        withinTransaction: async (transaction, changed) => {
          if (event === 'RESULT_SUCCESS') {
            await this.lifecycle.accrueCommission(transaction, changed, now);
          } else {
            await this.lifecycle.recordHoldRelease(transaction, changed, now);
          }
          if (record) {
            await this.idempotency.complete(
              record,
              { status: 200, body: { ...toPaymentView(changed) }, paymentRef },
              transaction,
            );
          }
        },
      });
      return toPaymentView(updated);
    } catch (error) {
      if (error instanceof ConflictException && record) {
        await this.idempotency.complete(record, {
          status: 409,
          body: this.problemBody(error),
          paymentRef,
        });
      }
      throw error;
    }
  }

  /** A refused saga step is a 422; an absent/unconfirmed ack is a 409. */
  private async refuseUnconfirmed(
    sagaType: string,
    paymentRef: string,
    step: string,
    label: string,
  ): Promise<never> {
    const ack = await this.funds.readStep(sagaType, paymentRef, step);
    if (ack?.status === 'REFUSED') {
      throw new UnprocessableEntityException({
        code: 'LEDGER_REFUSED',
        message: `S2 refused the ${label}.`,
      });
    }
    throw new ConflictException({
      code: 'LEDGER_UNCONFIRMED',
      message: `The ${label} is not confirmed; the hold is kept.`,
    });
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

  private async requirePayment(paymentRef: string): Promise<Payment> {
    const payment = await this.payments.findByRef(paymentRef);
    if (!payment) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
    }
    return payment;
  }

  private async pendingRetry(paymentRef: string): Promise<PaymentRetry | null> {
    const rows = (await this.retries.findByPayment(paymentRef)).filter(
      (row) => row.status === 'PENDING',
    );
    return rows.at(-1) ?? null;
  }

  private async byId(retryId: string): Promise<PaymentRetry | null> {
    return this.retries.findById(retryId);
  }
}
