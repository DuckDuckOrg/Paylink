import { ConflictException, Injectable } from '@nestjs/common';
import type { IdempotencyRecord, Payment, Prisma } from '@prisma/client';
import { QuoteRepository } from '../fees-commissions/repositories/quote.repository';
import type { PaymentEvent } from './domain/payment-event';
import { IdempotencyStore } from './idempotency-store.service';
import { PaymentAnalyticsProjector } from './payment-analytics.projector';
import { PaymentStateMachine } from './payment-state-machine.service';
import { AuditPort } from './ports/audit-port.port';
import { OutboxPort } from './ports/outbox-port.port';
import type { ActorContext } from './ports/actor-context.port';
import { PaymentRepository } from './repositories/payment.repository';
import { PaymentStateHistoryRepository } from './repositories/payment-state-history.repository';
import { PaymentTransaction, PaymentUnitOfWork } from './unit-of-work.port';

export interface OpenPaymentInput {
  payment: Prisma.PaymentUncheckedCreateInput;
  quoteId: string;
  actor: ActorContext;
  idempotency: IdempotencyRecord;
  now: Date;
}

export interface TransitionPaymentInput {
  payment: Payment;
  event: PaymentEvent;
  actor: ActorContext;
  auditAction: string;
  reason?: string | null;
  data?: Prisma.PaymentUpdateManyMutationInput;
  outboxEventType: string;
  outboxPayload: Record<string, unknown>;
  now: Date;
  /** Extra rows that must commit with the transition (commission, idempotency). */
  withinTransaction?: (transaction: PaymentTransaction, payment: Payment) => Promise<void>;
}

/**
 * The local-commit boundary for payment state. One transaction writes the
 * compare-and-set, history, S3 audit row, outbox event and any attached rows;
 * a lost race rolls all of them back together.
 */
@Injectable()
export class PaymentTransactionManager {
  constructor(
    private readonly unitOfWork: PaymentUnitOfWork,
    private readonly payments: PaymentRepository,
    private readonly history: PaymentStateHistoryRepository,
    private readonly quotes: QuoteRepository,
    private readonly stateMachine: PaymentStateMachine,
    private readonly idempotency: IdempotencyStore,
    private readonly audit: AuditPort,
    private readonly outbox: OutboxPort,
    private readonly analytics: PaymentAnalyticsProjector,
  ) {}

  /** T1: payment, history, audit, outbox, quote consumption and idempotency attach. */
  open(input: OpenPaymentInput): Promise<Payment> {
    return this.unitOfWork.run(async (transaction) => {
      const consumed = await this.quotes.consume(input.quoteId, input.now, transaction);
      if (!consumed) {
        throw new ConflictException({
          code: 'STATE_CONFLICT',
          message: 'This quote was already used by another payment.',
        });
      }

      const payment = await this.payments.create(input.payment, transaction);

      await this.history.append(
        {
          paymentRef: payment.paymentRef,
          fromState: null,
          toState: 'INITIATED',
          transitionEvent: 'PAYMENT_ACCEPTED',
          expectedStateVersion: 0,
          actorType: input.actor.actorType,
          actorId: input.actor.actorId,
          reason: null,
          occurredAt: input.now,
        },
        transaction,
      );

      await this.audit.record(
        {
          actorType: input.actor.actorType,
          actorId: input.actor.actorId,
          actorLabel: input.actor.actorType,
          action: 'PAYMENT_INITIATED',
          entityType: 'Payment',
          entityId: payment.paymentRef,
          paymentRef: payment.paymentRef,
          occurredAt: input.now,
        },
        transaction,
      );

      await this.outbox.append(
        {
          eventType: 'payment.initiated',
          aggregateType: 'Payment',
          aggregateId: payment.paymentRef,
          payload: { paymentRef: payment.paymentRef, quoteId: input.quoteId },
          occurredAt: input.now,
        },
        transaction,
      );

      await this.idempotency.attachPayment(input.idempotency, payment.paymentRef, transaction);

      return payment;
    });
  }

  /** One documented transition with its history, audit, outbox and attached rows. */
  transition(input: TransitionPaymentInput): Promise<Payment> {
    const toState = this.stateMachine.next(input.payment.state, input.event);

    return this.unitOfWork.run(async (transaction) => {
      const updated = await this.payments.transition(
        input.payment.paymentRef,
        input.payment.state,
        input.payment.stateVersion,
        { state: toState, ...input.data },
        transaction,
      );
      if (!updated) {
        throw new ConflictException({
          code: 'STATE_CONFLICT',
          message: 'The payment changed while this transition was being applied.',
        });
      }

      await this.history.append(
        {
          paymentRef: updated.paymentRef,
          fromState: input.payment.state,
          toState,
          transitionEvent: input.event,
          expectedStateVersion: input.payment.stateVersion,
          actorType: input.actor.actorType,
          actorId: input.actor.actorId,
          reason: input.reason ?? null,
          occurredAt: input.now,
        },
        transaction,
      );

      await this.audit.record(
        {
          actorType: input.actor.actorType,
          actorId: input.actor.actorId,
          actorLabel: input.actor.actorType,
          action: input.auditAction,
          entityType: 'Payment',
          entityId: updated.paymentRef,
          paymentRef: updated.paymentRef,
          reason: input.reason ?? null,
          occurredAt: input.now,
        },
        transaction,
      );

      await this.outbox.append(
        {
          eventType: input.outboxEventType,
          aggregateType: 'Payment',
          aggregateId: updated.paymentRef,
          // The state and owner make the event usable by S6 without a second
          // lookup; callers still supply their outcome-specific fields.
          payload: {
            ...input.outboxPayload,
            state: toState,
            ...(updated.customerId ? { customerId: updated.customerId } : {}),
          },
          occurredAt: input.now,
        },
        transaction,
      );

      await input.withinTransaction?.(transaction, updated);

      // The snapshot is part of the same local commit: a failure here rolls
      // the payment CAS, history, audit and every outbox row back together.
      await this.analytics.record(input.event, updated, transaction, input.now);

      return updated;
    });
  }
}
