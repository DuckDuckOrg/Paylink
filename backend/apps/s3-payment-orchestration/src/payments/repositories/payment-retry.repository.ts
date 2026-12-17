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

  create(
    data: Prisma.PaymentRetryUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<PaymentRetry> {
    return clientFor(this.prisma, transaction).paymentRetry.create({ data });
  }
}
