import { Injectable } from '@nestjs/common';
import type { PaymentRetry, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class PaymentRetryRepository {
  abstract findById(id: string): Promise<PaymentRetry | null>;
  abstract findMany(args?: Prisma.PaymentRetryFindManyArgs): Promise<PaymentRetry[]>;
  abstract create(data: Prisma.PaymentRetryCreateInput): Promise<PaymentRetry>;
}

@Injectable()
export class PrismaPaymentRetryRepository extends PaymentRetryRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<PaymentRetry | null> {
    return this.prisma.paymentRetry.findUnique({ where: { retryId: id } });
  }
  findMany(args?: Prisma.PaymentRetryFindManyArgs): Promise<PaymentRetry[]> {
    return this.prisma.paymentRetry.findMany(args);
  }

  create(data: Prisma.PaymentRetryCreateInput): Promise<PaymentRetry> {
    return this.prisma.paymentRetry.create({ data });
  }
}
