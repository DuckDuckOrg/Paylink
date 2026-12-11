import { Injectable } from '@nestjs/common';
import type { Payment, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class PaymentRepository {
  abstract findById(id: string): Promise<Payment | null>;
  abstract findMany(args?: Prisma.PaymentFindManyArgs): Promise<Payment[]>;
  abstract create(data: Prisma.PaymentCreateInput): Promise<Payment>;
}

@Injectable()
export class PrismaPaymentRepository extends PaymentRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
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
