import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Payment } from '@prisma/client';
import { BusinessCalendar } from '../../payments/business-calendar.service';
import { toPaymentView, type PaymentView } from '../../payments/domain/payment-view';
import { EscalationService } from '../../payments/escalation-service.service';
import { PaymentFundsService } from '../../payments/payment-funds.service';
import { PaymentTransactionManager } from '../../payments/payment-transaction-manager.service';
import { PaymentsService } from '../../payments/payments.service';
import type { ActorContext } from '../../payments/ports/actor-context.port';
import {
  PaymentResultPort,
  type ApplyResultCommand,
} from '../../payments/ports/payment-result-port.port';
import { PaymentRepository } from '../../payments/repositories/payment.repository';
import { PaymentRetryRepository } from '../../payments/repositories/payment-retry.repository';
import { ProcessedEventRepository } from '../../payments/repositories/processed-event.repository';
import type { PaymentTransaction } from '../../payments/unit-of-work.port';
import { escalationDeadline } from '../domain/resolution-outcome';

export const PAYMENT_RESULT_CONSUMER = 's3-payment-result';

const SYSTEM_ACTOR: ActorContext = {
  actorId: '00000000-0000-4000-8000-000000000000',
  actorType: 'SYSTEM',
  sessionId: 'payment-result',
  roles: [],
};

const TERMINAL = new Set(['COMPLETED', 'FAILED', 'REJECTED', 'REFUNDREQUESTED', 'REFUNDED']);

class AlreadyProcessedError extends Error {}

/**
 * The bridge from a normalized biller answer to the payment state machine.
 *
 * The funds step always runs first and is idempotent by `(sagaId, step)`; the
 * state change, history, audit, outbox, retry completion and event dedupe then
 * commit in one local transaction. A redelivered biller event has one effect.
 */
@Injectable()
export class PaymentResultAdapter extends PaymentResultPort {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly transactions: PaymentTransactionManager,
    private readonly funds: PaymentFundsService,
    private readonly retries: PaymentRetryRepository,
    private readonly processedEvents: ProcessedEventRepository,
    private readonly escalation: EscalationService,
    private readonly calendar: BusinessCalendar,
    private readonly lifecycle: PaymentsService,
  ) {
    super();
  }

  async applyResult(command: ApplyResultCommand): Promise<PaymentView> {
    const now = command.now ?? new Date();
    const payment = await this.payments.findByRef(command.paymentRef);
    if (!payment) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
    }

    if (
      command.eventId &&
      (await this.processedEvents.isProcessed(command.eventId, PAYMENT_RESULT_CONSUMER))
    ) {
      return toPaymentView(payment);
    }

    if (TERMINAL.has(payment.state)) {
      await this.escalateStaleResult(payment, command, now);
      await this.completePendingRetry(payment.paymentRef, 'terminal');
      return toPaymentView(payment);
    }

    if (command.result === null) {
      return this.applyNoBatchResult(payment, command, now);
    }

    // The resolver only owns Unknown and PendingBatch; a callback for another
    // live state belongs to the dispatch path, not here.
    if (payment.state !== 'UNKNOWN' && payment.state !== 'PENDINGBATCH') {
      return toPaymentView(payment);
    }

    switch (command.result.outcome) {
      case 'PENDING':
        return toPaymentView(payment);
      case 'SUCCESS':
        return this.applySuccess(payment, command, now);
      case 'REFUSED':
        return this.applyFailure(payment, command, now);
    }
  }

  private async applySuccess(
    payment: Payment,
    command: ApplyResultCommand,
    now: Date,
  ): Promise<PaymentView> {
    if (!(await this.funds.settle(payment))) {
      // Unconfirmed settlement: keep the state and the hold, let the retry run.
      return toPaymentView(payment);
    }
    return this.commit(
      payment,
      'RESULT_SUCCESS',
      'PAYMENT_COMPLETED',
      'payment.completed',
      { paymentRef: payment.paymentRef },
      { completedAt: now, refundDeadline: this.calendar.plusDays(now, 30) },
      command,
      now,
      (transaction, updated) => this.lifecycle.accrueCommission(transaction, updated, now),
    );
  }

  private async applyFailure(
    payment: Payment,
    command: ApplyResultCommand,
    now: Date,
  ): Promise<PaymentView> {
    if (!(await this.funds.release(payment))) {
      return toPaymentView(payment);
    }
    return this.commit(
      payment,
      'RESULT_FAILURE',
      'PAYMENT_FAILED',
      'payment.failed',
      { paymentRef: payment.paymentRef },
      { completedAt: now },
      command,
      now,
      (transaction, updated) => this.lifecycle.recordHoldRelease(transaction, updated, now),
    );
  }

  private async applyNoBatchResult(
    payment: Payment,
    command: ApplyResultCommand,
    now: Date,
  ): Promise<PaymentView> {
    if (payment.state !== 'PENDINGBATCH') {
      return toPaymentView(payment);
    }
    const retry = await this.latestRetry(payment.paymentRef);
    const deadline = escalationDeadline(
      'BATCH_RESULT',
      retry?.createdAt ?? payment.updatedAt,
      this.calendar,
    );
    if (!this.calendar.isAfter(now, deadline)) {
      return toPaymentView(payment);
    }

    return this.commit(
      payment,
      'NO_RESULT_BY_T2',
      'PAYMENT_ESCALATED',
      'payment.unknown',
      { paymentRef: payment.paymentRef, deadline: deadline.toISOString() },
      {},
      command,
      now,
      async (transaction) => {
        await this.escalation.escalate(
          payment.paymentRef,
          deadline,
          'no NetCo batch result by T+2',
          now,
          transaction,
        );
      },
    );
  }

  /** A late success after a release, or a late refusal after capture, is support work. */
  private async escalateStaleResult(
    payment: Payment,
    command: ApplyResultCommand,
    now: Date,
  ): Promise<void> {
    const outcome = command.result?.outcome;
    if (outcome === 'SUCCESS' && (payment.state === 'FAILED' || payment.state === 'REJECTED')) {
      await this.escalation.escalate(
        payment.paymentRef,
        now,
        'late success after a released payment',
        now,
      );
    } else if (
      outcome === 'REFUSED' &&
      (payment.state === 'COMPLETED' ||
        payment.state === 'REFUNDREQUESTED' ||
        payment.state === 'REFUNDED')
    ) {
      await this.escalation.escalate(
        payment.paymentRef,
        now,
        'late refusal after captured funds',
        now,
      );
    }
  }

  private async commit(
    payment: Payment,
    event: 'RESULT_SUCCESS' | 'RESULT_FAILURE' | 'NO_RESULT_BY_T2',
    auditAction: string,
    outboxEventType: string,
    outboxPayload: Record<string, unknown>,
    data: Record<string, unknown>,
    command: ApplyResultCommand,
    now: Date,
    extra?: (transaction: PaymentTransaction, updated: Payment) => Promise<void>,
  ): Promise<PaymentView> {
    const reason = command.result
      ? `${command.result.outcome} from biller${command.result.code ? `: ${command.result.code}` : ''}`
      : 'no batch result by T+2';

    try {
      const updated = await this.transactions.transition({
        payment,
        event,
        actor: SYSTEM_ACTOR,
        auditAction,
        reason: reason.slice(0, 255),
        outboxEventType,
        outboxPayload,
        now,
        data,
        withinTransaction: async (transaction, changed) => {
          if (command.eventId) {
            const claimed = await this.processedEvents.claim(
              command.eventId,
              PAYMENT_RESULT_CONSUMER,
              transaction,
            );
            if (!claimed) throw new AlreadyProcessedError();
          }
          await this.completePendingRetry(changed.paymentRef, reason, transaction);
          await extra?.(transaction, changed);
        },
      });
      return toPaymentView(updated);
    } catch (error) {
      // A lost CAS or a concurrent consumer means the other transaction owns
      // the effect; its committed row is the answer.
      if (error instanceof AlreadyProcessedError || error instanceof ConflictException) {
        const current = await this.payments.findByRef(command.paymentRef);
        if (current) return toPaymentView(current);
      }
      throw error;
    }
  }

  private async latestRetry(paymentRef: string) {
    const rows = await this.retries.findByPayment(paymentRef);
    return rows.at(-1) ?? null;
  }

  private async completePendingRetry(
    paymentRef: string,
    lastResult: string,
    transaction?: PaymentTransaction,
  ): Promise<void> {
    const pending = (await this.retries.findByPayment(paymentRef)).filter(
      (row) => row.status === 'PENDING',
    );
    const retry = pending.at(-1);
    if (retry) {
      await this.retries.complete(retry.retryId, lastResult, transaction);
    }
  }
}
