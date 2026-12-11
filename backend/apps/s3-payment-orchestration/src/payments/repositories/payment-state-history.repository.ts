import { Injectable } from '@nestjs/common';
import type { PaymentStateHistory, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class PaymentStateHistoryRepository {
  abstract findById(id: string): Promise<PaymentStateHistory | null>;
  abstract findMany(args?: Prisma.PaymentStateHistoryFindManyArgs): Promise<PaymentStateHistory[]>;
  abstract create(data: Prisma.PaymentStateHistoryCreateInput): Promise<PaymentStateHistory>;
}

@Injectable()
export class PrismaPaymentStateHistoryRepository extends PaymentStateHistoryRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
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
