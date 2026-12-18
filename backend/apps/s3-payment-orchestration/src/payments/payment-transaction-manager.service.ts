import { ConflictException, Injectable } from '@nestjs/common';
import { withTransactionRetry } from '@paylink/platform';
import { Prisma } from '@prisma/client';
import type {
  ActorType,
  AgentCommission,
  AuditRecord,
  CommissionStatus,
  IdempotencyRecord,
  Payment,
  PaymentActorType,
  PaymentRetry,
  PaymentState,
  PaymentStateHistory,
  RefundRecord,
  RefundRecordStatus,
  RefundRequest,
  RefundRequestStatus,
  RefundType,
  RetryKind,
  RetryStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { OutboxService } from '../outbox/outbox-service.service';
import { PaymentStateMachine } from './payment-state-machine.service';
import type { IdempotencyClaim } from './domain/idempotency-claim';

export interface PaymentTxContext {
  claimIdempotency(input: IdempotencyRecord): Promise<IdempotencyClaim>;
  completeIdempotency(input: {
    actorType: ActorType;
    actorId: string;
    endpoint: string;
    idempotencyKey: string;
    responseStatus: number;
    responseSnapshot: Prisma.InputJsonValue | null;
    paymentRef?: string | null;
    completedAt: Date;
  }): Promise<void>;
  consumeQuote(quoteId: string, consumedAt: Date): Promise<boolean>;
  createPayment(payment: {
    paymentRef: string;
    customerId: string;
    agentId: string | null;
    walletId: string;
    quoteId: string | null;
    billerId: string;
    serviceId: string;
    amountEgp: string;
    feeEgp: string;
    totalEgp: string;
    currency: string;
    state: PaymentState;
    stateVersion: number;
    actorType: PaymentActorType;
    actorId: string;
    rejectionReason: string | null;
    createdAt: Date;
    updatedAt: Date;
    completedAt: Date | null;
    refundDeadline: Date | null;
  }): Promise<Payment>;
  transitionPayment(input: {
    paymentRef: string;
    expectedState: PaymentState;
    expectedStateVersion: number;
    toState: PaymentState;
    rejectionReason?: string | null;
    completedAt?: Date | null;
    refundDeadline?: Date | null;
    occurredAt: Date;
  }): Promise<Payment>;
  appendHistory(history: {
    historyId: string;
    paymentRef: string;
    fromState: string | null;
    toState: string;
    transitionEvent: string;
    expectedStateVersion: number;
    actorType: string;
    actorId: string;
    reason: string | null;
    occurredAt: Date;
  }): Promise<PaymentStateHistory>;
  scheduleRetry(retry: {
    retryId: string;
    paymentRef: string;
    retryKind: RetryKind;
    attemptNo: number;
    maxAttempts: number;
    nextDueAt: Date;
    status: RetryStatus;
    lastResult: string | null;
  }): Promise<PaymentRetry>;
  createRefundRecord(record: {
    refundId: string;
    paymentRef: string;
    refundRequestId: string | null;
    refundType: RefundType;
    principalEgp: string;
    feeEgp: string;
    commissionEgp: string;
    status: RefundRecordStatus;
    ledgerTransactionId: string | null;
    auditId: string | null;
    reason: string | null;
  }): Promise<RefundRecord>;
  createCommission(commission: {
    commissionId: string;
    paymentRef: string;
    agentId: string;
    settlementId: string | null;
    ledgerTransactionId: string | null;
    baseFeeEgp: string;
    rateBps: number;
    amountEgp: string;
    status: CommissionStatus;
    auditId: string | null;
    accruedAt: Date;
  }): Promise<AgentCommission>;
  appendAudit(audit: {
    auditId: string;
    actorType: ActorType;
    actorId: string;
    actorLabel: string;
    action: string;
    entityType: string;
    entityId: string;
    paymentRef: string | null;
    reason: string | null;
    occurredAt: Date;
    retentionUntil: Date;
  }): Promise<AuditRecord>;
  appendOutbox(event: {
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    payload: Prisma.InputJsonValue;
    occurredAt: Date;
  }): Promise<void>;
  markRetriesDone(paymentRef: string): Promise<void>;
  createRefundRequest(input: {
    refundRequestId: string;
    paymentRef: string;
    requestedByCustomerId: string | null;
    priorState: string | null;
    refundDeadline: Date;
    reason: string | null;
    status: RefundRequestStatus;
    requestedAt: Date;
  }): Promise<RefundRequest>;
  updateRefundRequest(
    refundRequestId: string,
    data: {
      status: RefundRequestStatus;
      decidedAt: Date;
      approvedByStaffId?: string | null;
      auditId?: string | null;
    },
  ): Promise<RefundRequest>;
  reverseCommission(paymentRef: string): Promise<void>;
}

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

@Injectable()
export class PaymentTransactionManager {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly stateMachine: PaymentStateMachine,
  ) {}

  run<T>(work: (tx: PaymentTxContext) => Promise<T>): Promise<T> {
    return withTransactionRetry(() =>
      this.prisma.$transaction((client) => work(this.wrap(client))),
    );
  }

  private wrap(client: Prisma.TransactionClient): PaymentTxContext {
    return {
      claimIdempotency: async (record) => {
        try {
          const created = await client.idempotencyRecord.create({
            data: {
              ...record,
              responseSnapshot:
                record.responseSnapshot === null
                  ? Prisma.JsonNull
                  : (record.responseSnapshot as Prisma.InputJsonValue),
            },
          });
          return { record: created, claimed: true, payloadHashMatches: true };
        } catch (error) {
          if (!isUniqueViolation(error)) {
            throw error;
          }
          const existing = await client.idempotencyRecord.findUnique({
            where: {
              actorType_actorId_endpoint_idempotencyKey: {
                actorType: record.actorType,
                actorId: record.actorId,
                endpoint: record.endpoint,
                idempotencyKey: record.idempotencyKey,
              },
            },
          });
          if (!existing) {
            throw error;
          }
          return {
            record: existing,
            claimed: false,
            payloadHashMatches: existing.payloadHash === record.payloadHash,
          };
        }
      },
      completeIdempotency: async (input) => {
        await client.idempotencyRecord.update({
          where: {
            actorType_actorId_endpoint_idempotencyKey: {
              actorType: input.actorType,
              actorId: input.actorId,
              endpoint: input.endpoint,
              idempotencyKey: input.idempotencyKey,
            },
          },
          data: {
            status: 'COMPLETED',
            responseStatus: input.responseStatus,
            responseSnapshot:
              input.responseSnapshot === null ? Prisma.JsonNull : input.responseSnapshot,
            paymentRef: input.paymentRef ?? undefined,
            completedAt: input.completedAt,
          },
        });
      },
      consumeQuote: async (quoteId, consumedAt) => {
        const updated = await client.quote.updateMany({
          where: { quoteId, consumedAt: null },
          data: { consumedAt },
        });
        return updated.count === 1;
      },
      createPayment: (payment) =>
        client.payment.create({
          data: {
            ...payment,
            amountEgp: new Prisma.Decimal(payment.amountEgp),
            feeEgp: new Prisma.Decimal(payment.feeEgp),
            totalEgp: new Prisma.Decimal(payment.totalEgp),
          },
        }),
      transitionPayment: async (input) => {
        this.stateMachine.assertTransition(
          input.expectedState,
          input.toState,
          `${input.expectedState}->${input.toState}`,
        );
        const result = await client.payment.updateMany({
          where: {
            paymentRef: input.paymentRef,
            state: input.expectedState,
            stateVersion: input.expectedStateVersion,
          },
          data: {
            state: input.toState,
            stateVersion: input.expectedStateVersion + 1,
            ...(input.rejectionReason !== undefined
              ? { rejectionReason: input.rejectionReason }
              : {}),
            ...(input.completedAt !== undefined ? { completedAt: input.completedAt } : {}),
            ...(input.refundDeadline !== undefined ? { refundDeadline: input.refundDeadline } : {}),
            updatedAt: input.occurredAt,
          },
        });
        if (result.count !== 1) {
          throw new ConflictException({
            code: 'STATE_CONFLICT',
            message: `Compare-and-set failed for payment ${input.paymentRef}.`,
          });
        }
        const updated = await client.payment.findUnique({
          where: { paymentRef: input.paymentRef },
        });
        if (!updated) {
          throw new ConflictException({
            code: 'STATE_CONFLICT',
            message: `Payment ${input.paymentRef} disappeared.`,
          });
        }
        return updated;
      },
      appendHistory: (history) => client.paymentStateHistory.create({ data: history }),
      scheduleRetry: (retry) => client.paymentRetry.create({ data: retry }),
      createRefundRecord: (record) =>
        client.refundRecord.create({
          data: {
            ...record,
            principalEgp: new Prisma.Decimal(record.principalEgp),
            feeEgp: new Prisma.Decimal(record.feeEgp),
            commissionEgp: new Prisma.Decimal(record.commissionEgp),
          },
        }),
      createCommission: (commission) =>
        client.agentCommission.create({
          data: {
            ...commission,
            baseFeeEgp: new Prisma.Decimal(commission.baseFeeEgp),
            amountEgp: new Prisma.Decimal(commission.amountEgp),
          },
        }),
      appendAudit: (audit) => client.auditRecord.create({ data: audit }),
      appendOutbox: async (event) => {
        await this.outbox.append(event, client);
      },
      markRetriesDone: async (paymentRef) => {
        await client.paymentRetry.updateMany({
          where: { paymentRef, status: 'PENDING' },
          data: { status: 'DONE', lastResult: 'RESOLVED' },
        });
      },
      createRefundRequest: (input) => client.refundRequest.create({ data: input }),
      updateRefundRequest: (refundRequestId, data) =>
        client.refundRequest.update({ where: { refundRequestId }, data }),
      reverseCommission: async (paymentRef) => {
        await client.agentCommission.updateMany({
          where: { paymentRef, status: 'ACCRUED' },
          data: { status: 'REVERSED' },
        });
      },
    };
  }
}
