import { Injectable } from '@nestjs/common';
import type { PaymentStateHistory, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentTransaction } from '../unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class PaymentStateHistoryRepository {
  abstract append(
    history: Prisma.PaymentStateHistoryUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<PaymentStateHistory>;
  abstract findByPayment(paymentRef: string): Promise<PaymentStateHistory[]>;
  abstract findById(id: string): Promise<PaymentStateHistory | null>;
  abstract findMany(args?: Prisma.PaymentStateHistoryFindManyArgs): Promise<PaymentStateHistory[]>;
  abstract create(data: Prisma.PaymentStateHistoryCreateInput): Promise<PaymentStateHistory>;
}

@Injectable()
export class PrismaPaymentStateHistoryRepository extends PaymentStateHistoryRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  append(
    history: Prisma.PaymentStateHistoryUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<PaymentStateHistory> {
    return clientFor(this.prisma, transaction).paymentStateHistory.create({ data: history });
  }

  findByPayment(paymentRef: string): Promise<PaymentStateHistory[]> {
    return this.prisma.paymentStateHistory.findMany({
      where: { paymentRef },
      orderBy: [{ occurredAt: 'asc' }, { historyId: 'asc' }],
    });
  }

  findById(id: string): Promise<PaymentStateHistory | null> {
    return this.prisma.paymentStateHistory.findUnique({ where: { historyId: id } });
  }
  findMany(args?: Prisma.PaymentStateHistoryFindManyArgs): Promise<PaymentStateHistory[]> {
    return this.prisma.paymentStateHistory.findMany(args);
  }

  create(data: Prisma.PaymentStateHistoryCreateInput): Promise<PaymentStateHistory> {
    return this.prisma.paymentStateHistory.create({ data });
  }
}
