import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export interface RefundIntent {
  refundRequestId: string;
  paymentRef: string;
  attempts: number;
}

/**
 * The intent row (`refund_request` REQUESTED with a support approval marker)
 * and the committed view (`refund_record` + ledger key) are the two recovery
 * buffers. Completion is idempotent: the credit key is the refundRequestId and
 * the request can only move out of REQUESTED once.
 */
export abstract class RefundRecoveryRepository {
  abstract findRecoverable(
    now: Date,
    requestedBefore: Date,
    maxAttempts: number,
    limit: number,
  ): Promise<RefundIntent[]>;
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
        // Only support-approved intents may be resumed; an unapproved request
        // must never be credited by a background worker.
        approvalId: { not: null },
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
