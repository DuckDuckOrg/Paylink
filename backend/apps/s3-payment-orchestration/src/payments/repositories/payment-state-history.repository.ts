import { Injectable } from '@nestjs/common';
import type { PaymentStateHistory, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class PaymentStateHistoryRepository {
  abstract append(history: PaymentStateHistory): Promise<PaymentStateHistory>;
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

  append(history: PaymentStateHistory): Promise<PaymentStateHistory> {
    return this.prisma.paymentStateHistory.create({ data: history });
  }

  findByPayment(paymentRef: string): Promise<PaymentStateHistory[]> {
    return this.prisma.paymentStateHistory.findMany({
      where: { paymentRef },
      orderBy: { occurredAt: 'asc' },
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
