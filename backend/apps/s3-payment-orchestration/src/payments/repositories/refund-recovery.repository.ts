import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface RefundIntent {
  refundRequestId: string;
  paymentRef: string;
  attempts: number;
}

/**
 * The intent row (`refund_request` REQUESTED) and the committed view
 * (`refund_record` + ledger key) are the two recovery buffers. Completion is
 * idempotent: the credit key is the refundRequestId and the request can only
 * move out of REQUESTED once.
 */
export abstract class RefundRecoveryRepository {
  abstract findRecoverable(
    now: Date,
    requestedBefore: Date,
    maxAttempts: number,
    limit: number,
  ): Promise<RefundIntent[]>;
  abstract complete(refundRequestId: string, ledgerTransactionId: string, now: Date): Promise<void>;
  abstract markAttempt(refundRequestId: string, error: string, nextAttemptAt: Date): Promise<void>;
}

@Injectable()
export class PrismaRefundRecoveryRepository extends RefundRecoveryRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findRecoverable(
    now: Date,
    requestedBefore: Date,
    maxAttempts: number,
    limit: number,
  ): Promise<RefundIntent[]> {
    const rows = await this.prisma.refundRequest.findMany({
      where: {
        status: 'REQUESTED',
        requestedAt: { lt: requestedBefore },
        attempts: { lt: maxAttempts },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      orderBy: { requestedAt: 'asc' },
      take: limit,
      select: { refundRequestId: true, paymentRef: true, attempts: true },
    });
    return rows;
  }

  async complete(refundRequestId: string, ledgerTransactionId: string, now: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.refundRequest.updateMany({
        where: { refundRequestId, status: 'REQUESTED' },
        data: { status: 'APPROVED', decidedAt: now, nextAttemptAt: null, lastError: null },
      });
      if (updated.count === 0) {
        return;
      }

      await tx.outboxEvent.create({
        data: {
          eventType: 'refund.approved',
          aggregateType: 'RefundRequest',
          aggregateId: refundRequestId,
          payload: {
            refundRequestId,
            ledgerTransactionId,
          } as Prisma.InputJsonValue,
          occurredAt: now,
          status: 'PENDING',
          attempts: 0,
        },
      });
    });
  }

  async markAttempt(refundRequestId: string, error: string, nextAttemptAt: Date): Promise<void> {
    await this.prisma.refundRequest.update({
      where: { refundRequestId },
      data: {
        attempts: { increment: 1 },
        lastError: error.slice(0, 255),
        nextAttemptAt,
      },
    });
  }
}
