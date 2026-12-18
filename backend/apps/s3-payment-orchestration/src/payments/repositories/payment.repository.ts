import { Injectable } from '@nestjs/common';
import type { Payment, PaymentState, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentSearchFilter } from '../dto/payment-search.filter';
import type { PaymentTransaction } from '../unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class PaymentRepository {
  abstract save(payment: Payment): Promise<Payment>;
  abstract findByRef(paymentRef: string): Promise<Payment | null>;
  abstract findByQuoteId(quoteId: string): Promise<Payment | null>;
  abstract findDueForRetry(now: Date): Promise<Payment[]>;
  abstract search(filter: PaymentSearchFilter): Promise<Payment[]>;
  abstract findById(id: string): Promise<Payment | null>;
  abstract findMany(args?: Prisma.PaymentFindManyArgs): Promise<Payment[]>;
  abstract create(
    data: Prisma.PaymentUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<Payment>;
  /** Compare-and-set on `(paymentRef, expectedState, expectedVersion)`. */
  abstract transition(
    paymentRef: string,
    expectedState: PaymentState,
    expectedVersion: number,
    data: Prisma.PaymentUpdateManyMutationInput,
    transaction?: PaymentTransaction,
  ): Promise<Payment | null>;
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
      AND: [
        {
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
        },
        ...(filter.ownerActor
          ? [
              filter.ownerActor.actorType === 'CUSTOMER'
                ? { customerId: filter.ownerActor.actorId }
                : { agentId: filter.ownerActor.actorId },
            ]
          : []),
        ...(filter.after
          ? [
              {
                OR: [
                  { createdAt: { lt: filter.after.createdAt } },
                  {
                    createdAt: filter.after.createdAt,
                    paymentRef: { lt: filter.after.paymentRef },
                  },
                ],
              },
            ]
          : []),
      ],
    };

    return this.prisma.payment.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { paymentRef: 'desc' }],
      take: filter.limit ?? 25,
    });
  }

  findByQuoteId(quoteId: string): Promise<Payment | null> {
    return this.prisma.payment.findUnique({ where: { quoteId } });
  }

  findById(id: string): Promise<Payment | null> {
    return this.prisma.payment.findUnique({ where: { paymentRef: id } });
  }
  findMany(args?: Prisma.PaymentFindManyArgs): Promise<Payment[]> {
    return this.prisma.payment.findMany(args);
  }

  create(
    data: Prisma.PaymentUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<Payment> {
    return clientFor(this.prisma, transaction).payment.create({ data });
  }

  async transition(
    paymentRef: string,
    expectedState: PaymentState,
    expectedVersion: number,
    data: Prisma.PaymentUpdateManyMutationInput,
    transaction?: PaymentTransaction,
  ): Promise<Payment | null> {
    const client = clientFor(this.prisma, transaction);
    const updated = await client.payment.updateMany({
      where: { paymentRef, state: expectedState, stateVersion: expectedVersion },
      data: { ...data, stateVersion: { increment: 1 } },
    });
    return updated.count === 0 ? null : client.payment.findUnique({ where: { paymentRef } });
  }
}
