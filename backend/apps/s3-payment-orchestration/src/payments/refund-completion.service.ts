import { ConflictException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { Payment, RefundRequest } from '@prisma/client';
import { AgentCommissionRepository } from '../fees-commissions/repositories/agent-commission.repository';
import { toRefundRequestView, type RefundRequestView } from './domain/payment-detail';
import { IdempotencyStore } from './idempotency-store.service';
import { PaymentTransactionManager } from './payment-transaction-manager.service';
import type { ActorContext } from './ports/actor-context.port';
import { OutboxPort } from './ports/outbox-port.port';
import { PaymentRepository } from './repositories/payment.repository';
import { RefundRecordRepository } from './repositories/refund-record.repository';
import { RefundRequestRepository } from './repositories/refund-request.repository';

export interface CompleteRefundInput {
  refundRequestId: string;
  ledgerTransactionId: string;
  actor: ActorContext;
  now: Date;
}

/** The T17 completion the recovery worker depends on, without the HTTP layer. */
export abstract class RefundCompletionPort {
  abstract commissionFor(payment: Payment): Promise<Money>;
  abstract assertCreditable(refundRequestId: string): Promise<void>;
  abstract completeAfterCredit(input: CompleteRefundInput): Promise<RefundRequestView | null>;
}

/**
 * The T17 completion shared by the approval endpoint and recovery.
 *
 * The S2 credit is the external effect; this is the local one. It is keyed by
 * the refund request, so replaying it after a crash reads the same request and
 * either finishes the decision once or returns the stored one. A posted credit
 * is never compensated here: a failure leaves the request open for support.
 */
@Injectable()
export class RefundCompletionService extends RefundCompletionPort {
  constructor(
    private readonly transactions: PaymentTransactionManager,
    private readonly payments: PaymentRepository,
    private readonly refundRequests: RefundRequestRepository,
    private readonly refunds: RefundRecordRepository,
    private readonly commissions: AgentCommissionRepository,
    private readonly idempotency: IdempotencyStore,
    private readonly outbox: OutboxPort,
  ) {
    super();
  }

  /**
   * The commission the refund must reverse. An agent payment without an
   * accrued commission is refused rather than refunded with a silent zero.
   */
  async commissionFor(payment: Payment): Promise<Money> {
    const rows = await this.accruedCommissionRows(payment);
    return rows.reduce((sum, row) => sum.add(Money.from(row.amountEgp.toFixed(2))), Money.zero);
  }

  private async accruedCommissionRows(payment: Payment) {
    if (!payment.agentId) {
      return [];
    }
    const rows = (await this.commissions.findByPayment(payment.paymentRef)).filter(
      (row) => row.status === 'ACCRUED',
    );
    if (rows.length === 0) {
      throw new UnprocessableEntityException({
        code: 'COMMISSION_NOT_ACCRUED',
        message: 'The agent commission for this payment is not accrued; refund is not safe.',
      });
    }
    return rows;
  }

  /** Fails before the S2 credit when the refund could not be completed. */
  async assertCreditable(refundRequestId: string): Promise<void> {
    const request = await this.refundRequests.findById(refundRequestId);
    if (!request) {
      throw new Error(`refund request ${refundRequestId} not found`);
    }
    const payment = await this.payments.findByRef(request.paymentRef);
    if (!payment) {
      throw new Error(`payment ${request.paymentRef} not found`);
    }
    // Check the state before the credit, not only after it: a stale request
    // must not post money and then fail T17.
    if (payment.state !== 'REFUNDREQUESTED') {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: `The payment is ${payment.state}, not awaiting a refund decision.`,
      });
    }
    await this.commissionFor(payment);
  }

  async completeAfterCredit(input: CompleteRefundInput): Promise<RefundRequestView | null> {
    const request = await this.refundRequests.findById(input.refundRequestId);
    if (!request) {
      return null;
    }
    if (request.status !== 'REQUESTED') {
      return toRefundRequestView(request);
    }
    if (!request.approvalId) {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: 'The refund request has no approval decision.',
      });
    }

    const payment = await this.payments.findByRef(request.paymentRef);
    if (!payment) {
      return null;
    }
    if (payment.state !== 'REFUNDREQUESTED') {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: `The payment is ${payment.state}, not awaiting a refund decision.`,
      });
    }

    const commissionRows = await this.accruedCommissionRows(payment);
    const commission = commissionRows.reduce(
      (sum, row) => sum.add(Money.from(row.amountEgp.toFixed(2))),
      Money.zero,
    );
    let decided: RefundRequest | null = null;

    await this.transactions.transition({
      payment,
      event: 'REFUND_APPROVED',
      actor: input.actor,
      auditAction: 'REFUND_APPROVED',
      reason: request.reason ?? 'support approved refund',
      outboxEventType: 'payment.refunded',
      outboxPayload: {
        paymentRef: payment.paymentRef,
        refundRequestId: request.refundRequestId,
      },
      now: input.now,
      withinTransaction: async (transaction) => {
        decided = await this.refundRequests.approve(
          request.refundRequestId,
          request.approvalId!,
          input.now,
          transaction,
        );
        if (!decided) {
          throw new ConflictException({
            code: 'STATE_CONFLICT',
            message: 'The refund request was already decided.',
          });
        }

        await this.refunds.create(
          {
            paymentRef: payment.paymentRef,
            refundRequestId: request.refundRequestId,
            refundType: 'FULL_REVERSAL',
            principalEgp: payment.amountEgp.toFixed(2),
            feeEgp: payment.feeEgp.toFixed(2),
            commissionEgp: commission.amount,
            status: 'POSTED',
            ledgerTransactionId: input.ledgerTransactionId,
            reason: request.reason ?? 'support approved refund',
            createdAt: input.now,
          },
          transaction,
        );

        // A reversal is a linked REVERSED row, never a second accrual
        // (CommissionCalculator): the accrual history stays intact.
        for (const row of commissionRows) {
          await this.commissions.create(
            {
              paymentRef: payment.paymentRef,
              agentId: row.agentId,
              ledgerTransactionId: input.ledgerTransactionId,
              baseFeeEgp: row.baseFeeEgp,
              rateBps: row.rateBps,
              amountEgp: row.amountEgp,
              status: 'REVERSED',
              reversalOfId: row.commissionId,
              accruedAt: input.now,
            },
            transaction,
          );
        }

        await this.outbox.append(
          {
            eventType: 'refund.approved',
            aggregateType: 'RefundRequest',
            aggregateId: request.refundRequestId,
            payload: {
              refundRequestId: request.refundRequestId,
              paymentRef: payment.paymentRef,
              ledgerTransactionId: input.ledgerTransactionId,
            },
            occurredAt: input.now,
          },
          transaction,
        );

        const idempotency = await this.idempotency.findById(request.approvalId!);
        if (idempotency && idempotency.status === 'IN_FLIGHT') {
          await this.idempotency.complete(
            idempotency,
            {
              status: 200,
              body: { ...toRefundRequestView(decided) },
              paymentRef: payment.paymentRef,
            },
            transaction,
          );
        }
      },
    });

    return decided ? toRefundRequestView(decided) : null;
  }
}
