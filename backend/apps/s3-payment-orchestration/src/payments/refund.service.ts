import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ActorType } from '@prisma/client';
import { isUUID } from 'class-validator';
import type { RefundDecisionCommandDto, RefundRequestCommandDto } from './dto/payments.dto';
import {
  hashPayRequestPayload,
  replayOrThrow,
  requirePaymentIdempotencyKey,
} from './idempotency-store.service';
import type { PaymentActor } from './pay-bill.service';
import { PaymentClosedPolicy } from './payment-closed-policy.service';
import type { PaymentTxContext } from './payment-transaction-manager.service';
import { PaymentTransactionManager } from './payment-transaction-manager.service';
import { RefundResumePort } from './ports/refund-resume.port';
import { PaymentRepository } from './repositories/payment.repository';
import { RefundRequestRepository } from './repositories/refund-request.repository';

export const REQUEST_REFUND_ENDPOINT = 'POST /payments/:paymentRef/refunds';
export const APPROVE_REFUND_ENDPOINT = 'POST /refunds/:refundRequestId/approve';
export const REJECT_REFUND_ENDPOINT = 'POST /refunds/:refundRequestId/reject';

const IDEMPOTENCY_RETENTION_DAYS = 90;

export interface RefundRuntime {
  runTx<T>(work: (tx: PaymentTxContext) => Promise<T>): Promise<T>;
  payments: PaymentRepository;
  refunds: RefundRequestRepository;
  resume: RefundResumePort;
  closedPolicy: PaymentClosedPolicy;
}

@Injectable()
export class RefundDependencies implements RefundRuntime {
  constructor(
    private readonly txManager: PaymentTransactionManager,
    readonly payments: PaymentRepository,
    readonly refunds: RefundRequestRepository,
    readonly resume: RefundResumePort,
    readonly closedPolicy: PaymentClosedPolicy,
  ) {}

  runTx<T>(work: (tx: PaymentTxContext) => Promise<T>): Promise<T> {
    return this.txManager.run(work);
  }
}

const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * 86_400_000);

const addYears = (date: Date, years: number): Date => {
  const result = new Date(date);
  result.setFullYear(result.getFullYear() + years);
  return result;
};

const money = (value: { toString(): string } | string): string =>
  typeof value === 'string' ? value : value.toString();

async function claimIdempotency(
  runtime: RefundRuntime,
  actorType: ActorType,
  actorId: string,
  endpoint: string,
  rawKey: string | undefined,
  payload: unknown,
  now: Date,
): Promise<{ key: string; replayed: unknown | null }> {
  const key = requirePaymentIdempotencyKey(rawKey);
  const payloadHash = hashPayRequestPayload(payload);
  const outcome = await runtime.runTx(async (tx) => {
    const claim = await tx.claimIdempotency({
      idempotencyId: randomUUID(),
      actorType,
      actorId,
      endpoint,
      idempotencyKey: key,
      payloadHash,
      responseSnapshot: null,
      responseStatus: null,
      status: 'IN_FLIGHT',
      paymentRef: null,
      startedAt: now,
      completedAt: null,
      retentionUntil: addDays(now, IDEMPOTENCY_RETENTION_DAYS),
    });
    if (!claim.claimed) {
      if (!claim.payloadHashMatches) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'Idempotency-Key reused with a different payload.',
        });
      }
      if (claim.record.status === 'COMPLETED') {
        return { replayed: replayOrThrow(claim.record) };
      }
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'An identical refund request is still in flight.',
      });
    }
    return { replayed: null };
  });
  return { key, replayed: outcome.replayed };
}

function requireActor(
  actor: PaymentActor,
  types: string[],
): { actorId: string; actorType: ActorType } {
  if (!actor.actorId || !isUUID(actor.actorId) || !types.includes(actor.actorType ?? '')) {
    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: `Actor must be one of: ${types.join(', ')}.`,
    });
  }
  return { actorId: actor.actorId, actorType: actor.actorType as ActorType };
}

export async function executeRequestRefund(
  runtime: RefundRuntime,
  paymentRef: string,
  request: RefundRequestCommandDto,
  idempotencyKey: string | undefined,
  actor: PaymentActor,
): Promise<unknown> {
  const { actorId, actorType } = requireActor(actor, ['CUSTOMER']);
  const now = new Date();
  const payment = await runtime.payments.findByRef(paymentRef);
  if (!payment) {
    throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
  }
  if (payment.customerId !== actorId) {
    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: 'Customers may only request refunds for their own payments.',
    });
  }
  const latest = await runtime.refunds.findLatestForPayment(paymentRef);
  if (latest?.status === 'REQUESTED') {
    throw new ConflictException({
      code: 'STATE_CONFLICT',
      message: 'A refund request is already open for this payment.',
    });
  }

  const claim = await claimIdempotency(
    runtime,
    actorType,
    actorId,
    REQUEST_REFUND_ENDPOINT,
    idempotencyKey,
    { paymentRef, reason: request.reason },
    now,
  );
  if (claim.replayed) {
    return claim.replayed;
  }

  if (payment.state === 'FAILED') {
    return runtime.runTx(async (tx) => {
      await tx.appendAudit({
        auditId: randomUUID(),
        actorType,
        actorId,
        actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
        action: 'REFUND_NOTHING_TO_REFUND',
        entityType: 'Payment',
        entityId: paymentRef,
        paymentRef,
        reason: request.reason.slice(0, 255),
        occurredAt: now,
        retentionUntil: addYears(now, 7),
      });
      const snapshot = {
        paymentRef,
        refundRequestId: null,
        status: 'NOTHING_TO_REFUND',
        creditEgp: '0.00',
      };
      await tx.completeIdempotency({
        actorType,
        actorId,
        endpoint: REQUEST_REFUND_ENDPOINT,
        idempotencyKey: claim.key,
        responseStatus: 200,
        responseSnapshot: snapshot,
        paymentRef,
        completedAt: now,
      });
      return snapshot;
    });
  }

  if (payment.state !== 'COMPLETED') {
    throw new ConflictException({
      code: 'STATE_CONFLICT',
      message: `Payment is ${payment.state}; only COMPLETED payments are refundable.`,
    });
  }
  if (runtime.closedPolicy.isClosed(payment, now)) {
    throw new ConflictException({
      code: 'STATE_CONFLICT',
      message: 'The refund window for this payment has closed.',
    });
  }

  return runtime.runTx(async (tx) => {
    const updated = await tx.transitionPayment({
      paymentRef,
      expectedState: 'COMPLETED',
      expectedStateVersion: payment.stateVersion,
      toState: 'REFUNDREQUESTED',
      occurredAt: now,
    });
    const refund = await tx.createRefundRequest({
      refundRequestId: randomUUID(),
      paymentRef,
      requestedByCustomerId: actorId,
      priorState: 'COMPLETED',
      refundDeadline: payment.refundDeadline ?? now,
      reason: request.reason.slice(0, 255),
      status: 'REQUESTED',
      requestedAt: now,
    });
    await tx.appendHistory({
      historyId: randomUUID(),
      paymentRef,
      fromState: 'COMPLETED',
      toState: 'REFUNDREQUESTED',
      transitionEvent: 'REFUND_REQUESTED',
      expectedStateVersion: updated.stateVersion - 1,
      actorType,
      actorId,
      reason: request.reason.slice(0, 255),
      occurredAt: now,
    });
    await tx.appendAudit({
      auditId: randomUUID(),
      actorType,
      actorId,
      actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
      action: 'REFUND_REQUESTED',
      entityType: 'RefundRequest',
      entityId: refund.refundRequestId,
      paymentRef,
      reason: request.reason.slice(0, 255),
      occurredAt: now,
      retentionUntil: addYears(now, 7),
    });
    await tx.appendOutbox({
      eventType: 'refund.requested',
      aggregateType: 'RefundRequest',
      aggregateId: refund.refundRequestId,
      payload: {
        refundRequestId: refund.refundRequestId,
        paymentRef,
        customerId: actorId,
        reason: request.reason,
      },
      occurredAt: now,
    });
    const snapshot = {
      refundRequestId: refund.refundRequestId,
      paymentRef,
      status: refund.status,
      paymentState: updated.state,
    };
    await tx.completeIdempotency({
      actorType,
      actorId,
      endpoint: REQUEST_REFUND_ENDPOINT,
      idempotencyKey: claim.key,
      responseStatus: 201,
      responseSnapshot: snapshot,
      paymentRef,
      completedAt: now,
    });
    return snapshot;
  });
}

export async function executeApproveRefund(
  runtime: RefundRuntime,
  refundRequestId: string,
  request: RefundDecisionCommandDto,
  idempotencyKey: string | undefined,
  actor: PaymentActor,
): Promise<unknown> {
  const { actorId, actorType } = requireActor(actor, ['STAFF']);
  const now = new Date();
  const refund = await runtime.refunds.findById(refundRequestId);
  if (!refund) {
    throw new NotFoundException({ code: 'NOT_FOUND', message: 'Refund request not found.' });
  }
  if (refund.status !== 'REQUESTED') {
    throw new ConflictException({
      code: 'STATE_CONFLICT',
      message: `Refund request is ${refund.status}, not REQUESTED.`,
    });
  }
  const payment = await runtime.payments.findByRef(refund.paymentRef);
  if (!payment) {
    throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
  }
  if (payment.state !== 'REFUNDREQUESTED') {
    throw new ConflictException({
      code: 'STATE_CONFLICT',
      message: `Payment is ${payment.state}, not REFUNDREQUESTED.`,
    });
  }

  const claim = await claimIdempotency(
    runtime,
    actorType,
    actorId,
    APPROVE_REFUND_ENDPOINT,
    idempotencyKey,
    { refundRequestId, reason: request.reason },
    now,
  );
  if (claim.replayed) {
    return claim.replayed;
  }

  const credit = await runtime.resume.credit({
    refundRequestId: refund.refundRequestId,
    paymentRef: refund.paymentRef,
    attempts: refund.attempts,
  });

  return runtime.runTx(async (tx) => {
    const updated = await tx.transitionPayment({
      paymentRef: refund.paymentRef,
      expectedState: 'REFUNDREQUESTED',
      expectedStateVersion: payment.stateVersion,
      toState: 'REFUNDED',
      occurredAt: now,
    });
    const audit = await tx.appendAudit({
      auditId: randomUUID(),
      actorType,
      actorId,
      actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
      action: 'REFUND_APPROVED',
      entityType: 'RefundRequest',
      entityId: refundRequestId,
      paymentRef: refund.paymentRef,
      reason: request.reason.slice(0, 255),
      occurredAt: now,
      retentionUntil: addYears(now, 7),
    });
    await tx.updateRefundRequest(refundRequestId, {
      status: 'APPROVED',
      decidedAt: now,
      approvedByStaffId: actorId,
      auditId: audit.auditId,
    });
    await tx.createRefundRecord({
      refundId: randomUUID(),
      paymentRef: refund.paymentRef,
      refundRequestId,
      refundType: 'FULL_REVERSAL',
      principalEgp: money(payment.amountEgp),
      feeEgp: money(payment.feeEgp),
      commissionEgp: '0.00',
      status: 'POSTED',
      ledgerTransactionId: credit.ledgerTransactionId,
      auditId: audit.auditId,
      reason: request.reason.slice(0, 255),
    });
    await tx.reverseCommission(refund.paymentRef);
    await tx.appendHistory({
      historyId: randomUUID(),
      paymentRef: refund.paymentRef,
      fromState: 'REFUNDREQUESTED',
      toState: 'REFUNDED',
      transitionEvent: 'REFUND_APPROVED',
      expectedStateVersion: updated.stateVersion - 1,
      actorType,
      actorId,
      reason: request.reason.slice(0, 255),
      occurredAt: now,
    });
    await tx.appendOutbox({
      eventType: 'refund.approved',
      aggregateType: 'RefundRequest',
      aggregateId: refundRequestId,
      payload: {
        refundRequestId,
        paymentRef: refund.paymentRef,
        ledgerTransactionId: credit.ledgerTransactionId,
      },
      occurredAt: now,
    });
    await tx.appendOutbox({
      eventType: 'payment.result',
      aggregateType: 'PaymentResult',
      aggregateId: refund.paymentRef,
      payload: { paymentRef: refund.paymentRef, state: 'REFUNDED' },
      occurredAt: now,
    });
    const snapshot = {
      refundRequestId,
      paymentRef: refund.paymentRef,
      status: 'APPROVED',
      paymentState: updated.state,
    };
    await tx.completeIdempotency({
      actorType,
      actorId,
      endpoint: APPROVE_REFUND_ENDPOINT,
      idempotencyKey: claim.key,
      responseStatus: 200,
      responseSnapshot: snapshot,
      paymentRef: refund.paymentRef,
      completedAt: now,
    });
    return snapshot;
  });
}

export async function executeRejectRefund(
  runtime: RefundRuntime,
  refundRequestId: string,
  request: RefundDecisionCommandDto,
  idempotencyKey: string | undefined,
  actor: PaymentActor,
): Promise<unknown> {
  const { actorId, actorType } = requireActor(actor, ['STAFF']);
  const now = new Date();
  const refund = await runtime.refunds.findById(refundRequestId);
  if (!refund) {
    throw new NotFoundException({ code: 'NOT_FOUND', message: 'Refund request not found.' });
  }
  if (refund.status !== 'REQUESTED') {
    throw new ConflictException({
      code: 'STATE_CONFLICT',
      message: `Refund request is ${refund.status}, not REQUESTED.`,
    });
  }
  const payment = await runtime.payments.findByRef(refund.paymentRef);
  if (!payment) {
    throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found.' });
  }
  if (payment.state !== 'REFUNDREQUESTED') {
    throw new ConflictException({
      code: 'STATE_CONFLICT',
      message: `Payment is ${payment.state}, not REFUNDREQUESTED.`,
    });
  }

  const claim = await claimIdempotency(
    runtime,
    actorType,
    actorId,
    REJECT_REFUND_ENDPOINT,
    idempotencyKey,
    { refundRequestId, reason: request.reason },
    now,
  );
  if (claim.replayed) {
    return claim.replayed;
  }

  return runtime.runTx(async (tx) => {
    const updated = await tx.transitionPayment({
      paymentRef: refund.paymentRef,
      expectedState: 'REFUNDREQUESTED',
      expectedStateVersion: payment.stateVersion,
      toState: 'COMPLETED',
      occurredAt: now,
    });
    const audit = await tx.appendAudit({
      auditId: randomUUID(),
      actorType,
      actorId,
      actorLabel: `${actorType.toLowerCase()}:${actorId}`.slice(0, 80),
      action: 'REFUND_REJECTED',
      entityType: 'RefundRequest',
      entityId: refundRequestId,
      paymentRef: refund.paymentRef,
      reason: request.reason.slice(0, 255),
      occurredAt: now,
      retentionUntil: addYears(now, 7),
    });
    await tx.updateRefundRequest(refundRequestId, {
      status: 'REJECTED',
      decidedAt: now,
      auditId: audit.auditId,
    });
    await tx.appendHistory({
      historyId: randomUUID(),
      paymentRef: refund.paymentRef,
      fromState: 'REFUNDREQUESTED',
      toState: 'COMPLETED',
      transitionEvent: 'REFUND_REJECTED',
      expectedStateVersion: updated.stateVersion - 1,
      actorType,
      actorId,
      reason: request.reason.slice(0, 255),
      occurredAt: now,
    });
    await tx.appendOutbox({
      eventType: 'refund.rejected',
      aggregateType: 'RefundRequest',
      aggregateId: refundRequestId,
      payload: { refundRequestId, paymentRef: refund.paymentRef, reason: request.reason },
      occurredAt: now,
    });
    const snapshot = {
      refundRequestId,
      paymentRef: refund.paymentRef,
      status: 'REJECTED',
      paymentState: updated.state,
    };
    await tx.completeIdempotency({
      actorType,
      actorId,
      endpoint: REJECT_REFUND_ENDPOINT,
      idempotencyKey: claim.key,
      responseStatus: 200,
      responseSnapshot: snapshot,
      paymentRef: refund.paymentRef,
      completedAt: now,
    });
    return snapshot;
  });
}
