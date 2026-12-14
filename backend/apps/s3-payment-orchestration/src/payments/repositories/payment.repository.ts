import { Injectable } from '@nestjs/common';
import type { Payment, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentSearchFilter } from '../dto/payment-search.filter';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class PaymentRepository {
  abstract save(payment: Payment): Promise<Payment>;
  abstract findByRef(paymentRef: string): Promise<Payment | null>;
  abstract findDueForRetry(now: Date): Promise<Payment[]>;
  abstract search(filter: PaymentSearchFilter): Promise<Payment[]>;
  abstract findById(id: string): Promise<Payment | null>;
  abstract findMany(args?: Prisma.PaymentFindManyArgs): Promise<Payment[]>;
  abstract create(data: Prisma.PaymentCreateInput): Promise<Payment>;
}

@Injectable()
export class PrismaPaymentRepository extends PaymentRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(payment: Payment): Promise<Payment> {
    const { paymentRef, ...data } = payment;
    return this.prisma.payment.upsert({
      where: { paymentRef },
      update: data,
      create: payment,
    });
  }

  findByRef(paymentRef: string): Promise<Payment | null> {
    return this.prisma.payment.findUnique({ where: { paymentRef } });
  }

  findDueForRetry(now: Date): Promise<Payment[]> {
    return this.prisma.payment.findMany({
      where: { retries: { some: { status: 'PENDING', nextDueAt: { lte: now } } } },
      orderBy: { updatedAt: 'asc' },
    });
  }

  search(filter: PaymentSearchFilter): Promise<Payment[]> {
    const where: Prisma.PaymentWhereInput = {
      ...(filter.paymentRef ? { paymentRef: filter.paymentRef } : {}),
      ...(filter.customerId ? { customerId: filter.customerId } : {}),
      ...(filter.agentId ? { agentId: filter.agentId } : {}),
      ...(filter.billerId ? { billerId: filter.billerId } : {}),
      ...(filter.state ? { state: filter.state } : {}),
      ...(filter.from || filter.to
        ? {
            createdAt: {
              ...(filter.from ? { gte: filter.from } : {}),
              ...(filter.to ? { lt: filter.to } : {}),
            },
          }
        : {}),
    };

    return this.prisma.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: filter.limit ?? 50,
      ...(filter.cursor ? { cursor: { paymentRef: filter.cursor }, skip: 1 } : {}),
    });
  }

  findById(id: string): Promise<Payment | null> {
    return this.prisma.payment.findUnique({ where: { paymentRef: id } });
  }
  findMany(args?: Prisma.PaymentFindManyArgs): Promise<Payment[]> {
    return this.prisma.payment.findMany(args);
  }

  create(data: Prisma.PaymentCreateInput): Promise<Payment> {
    return this.prisma.payment.create({ data });
  }
}
