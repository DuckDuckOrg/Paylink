import { Injectable } from '@nestjs/common';
import type { PaymentRetry, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentTransaction } from '../unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class PaymentRetryRepository {
  abstract save(retry: PaymentRetry): Promise<PaymentRetry>;
  abstract findDue(now: Date): Promise<PaymentRetry[]>;
  abstract findByPayment(paymentRef: string): Promise<PaymentRetry[]>;
  abstract findById(id: string): Promise<PaymentRetry | null>;
  abstract findMany(args?: Prisma.PaymentRetryFindManyArgs): Promise<PaymentRetry[]>;
  /**
   * Leases one due retry to this worker by compare-and-set on
   * `(retryId, attemptNo, PENDING, nextDueAt <= now)`. Two workers cannot
   * process the same attempt; a crashed worker's lease expires.
   */
  abstract claim(
    retryId: string,
    expectedAttemptNo: number,
    now: Date,
    leaseUntil: Date,
  ): Promise<boolean>;
  /** Moves a claimed attempt forward (or to DONE/EXHAUSTED) if it is still ours. */
  abstract advance(
    retryId: string,
    expectedAttemptNo: number,
    data: Prisma.PaymentRetryUpdateManyMutationInput,
  ): Promise<boolean>;
  /** Marks the pending retry DONE inside the payment transaction. */
  abstract complete(
    retryId: string,
    lastResult: string,
    transaction?: PaymentTransaction,
  ): Promise<void>;
  abstract create(
    data: Prisma.PaymentRetryUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<PaymentRetry>;
}

@Injectable()
export class PrismaPaymentRetryRepository extends PaymentRetryRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(retry: PaymentRetry): Promise<PaymentRetry> {
    const { retryId, ...data } = retry;
    return this.prisma.paymentRetry.upsert({
      where: { retryId },
      update: data,
      create: retry,
    });
  }

  findDue(now: Date): Promise<PaymentRetry[]> {
    return this.prisma.paymentRetry.findMany({
      where: { status: 'PENDING', nextDueAt: { lte: now } },
      orderBy: { nextDueAt: 'asc' },
    });
  }

  findByPayment(paymentRef: string): Promise<PaymentRetry[]> {
    return this.prisma.paymentRetry.findMany({
      where: { paymentRef },
      orderBy: { createdAt: 'asc' },
    });
  }

  findById(id: string): Promise<PaymentRetry | null> {
    return this.prisma.paymentRetry.findUnique({ where: { retryId: id } });
  }
  findMany(args?: Prisma.PaymentRetryFindManyArgs): Promise<PaymentRetry[]> {
    return this.prisma.paymentRetry.findMany(args);
  }

  async claim(
    retryId: string,
    expectedAttemptNo: number,
    now: Date,
    leaseUntil: Date,
  ): Promise<boolean> {
    const claimed = await this.prisma.paymentRetry.updateMany({
      where: {
        retryId,
        attemptNo: expectedAttemptNo,
        status: 'PENDING',
        nextDueAt: { lte: now },
      },
      data: { nextDueAt: leaseUntil },
    });
    return claimed.count === 1;
  }

  async advance(
    retryId: string,
    expectedAttemptNo: number,
    data: Prisma.PaymentRetryUpdateManyMutationInput,
  ): Promise<boolean> {
    const advanced = await this.prisma.paymentRetry.updateMany({
      where: { retryId, attemptNo: expectedAttemptNo, status: 'PENDING' },
      data,
    });
    return advanced.count === 1;
  }

  async complete(
    retryId: string,
    lastResult: string,
    transaction?: PaymentTransaction,
  ): Promise<void> {
    await clientFor(this.prisma, transaction).paymentRetry.updateMany({
      where: { retryId, status: 'PENDING' },
      data: { status: 'DONE', lastResult: lastResult.slice(0, 255) },
    });
  }

  create(
    data: Prisma.PaymentRetryUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<PaymentRetry> {
    return clientFor(this.prisma, transaction).paymentRetry.create({ data });
  }
}
