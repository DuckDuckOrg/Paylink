import { Injectable } from '@nestjs/common';
import type { Prisma, RefundRequest } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentTransaction } from '../unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

/**
 * The refund request is the durable intent behind T15/T17/T18. The payment
 * compare-and-set is the real serialization; the partial unique index on open
 * requests is the database backstop.
 */
export abstract class RefundRequestRepository {
  abstract findByPayment(paymentRef: string): Promise<RefundRequest[]>;
  abstract findById(refundRequestId: string): Promise<RefundRequest | null>;
  abstract findOpenByPayment(paymentRef: string): Promise<RefundRequest | null>;
  abstract create(
    data: Prisma.RefundRequestUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<RefundRequest>;
  /** Claims the durable approval marker before the S2 credit is attempted. */
  abstract markApproval(
    refundRequestId: string,
    approvalId: string,
    staffId: string,
    transaction?: PaymentTransaction,
  ): Promise<boolean>;
  abstract approve(
    refundRequestId: string,
    approvalId: string,
    now: Date,
    transaction?: PaymentTransaction,
  ): Promise<RefundRequest | null>;
  abstract reject(
    refundRequestId: string,
    decisionId: string,
    now: Date,
    transaction?: PaymentTransaction,
  ): Promise<RefundRequest | null>;
}

@Injectable()
export class PrismaRefundRequestRepository extends RefundRequestRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findByPayment(paymentRef: string): Promise<RefundRequest[]> {
    return this.prisma.refundRequest.findMany({
      where: { paymentRef },
      orderBy: { requestedAt: 'desc' },
    });
  }

  findById(refundRequestId: string): Promise<RefundRequest | null> {
    return this.prisma.refundRequest.findUnique({ where: { refundRequestId } });
  }

  findOpenByPayment(paymentRef: string): Promise<RefundRequest | null> {
    return this.prisma.refundRequest.findFirst({
      where: { paymentRef, status: 'REQUESTED' },
      orderBy: { requestedAt: 'desc' },
    });
  }

  create(
    data: Prisma.RefundRequestUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<RefundRequest> {
    return clientFor(this.prisma, transaction).refundRequest.create({ data });
  }

  async markApproval(
    refundRequestId: string,
    approvalId: string,
    staffId: string,
    transaction?: PaymentTransaction,
  ): Promise<boolean> {
    const updated = await clientFor(this.prisma, transaction).refundRequest.updateMany({
      where: { refundRequestId, status: 'REQUESTED', approvalId: null },
      data: { approvalId, approvedByStaffId: staffId },
    });
    return updated.count === 1;
  }

  async approve(
    refundRequestId: string,
    approvalId: string,
    now: Date,
    transaction?: PaymentTransaction,
  ): Promise<RefundRequest | null> {
    const client = clientFor(this.prisma, transaction);
    const updated = await client.refundRequest.updateMany({
      where: { refundRequestId, status: 'REQUESTED', approvalId },
      data: { status: 'APPROVED', decidedAt: now },
    });
    return updated.count === 0
      ? null
      : client.refundRequest.findUnique({ where: { refundRequestId } });
  }

  async reject(
    refundRequestId: string,
    decisionId: string,
    now: Date,
    transaction?: PaymentTransaction,
  ): Promise<RefundRequest | null> {
    const client = clientFor(this.prisma, transaction);
    const updated = await client.refundRequest.updateMany({
      // An approval marker means a credit may be in flight: never reject it.
      where: { refundRequestId, status: 'REQUESTED', approvalId: null },
      data: { status: 'REJECTED', decisionId, decidedAt: now },
    });
    return updated.count === 0
      ? null
      : client.refundRequest.findUnique({ where: { refundRequestId } });
  }
}
