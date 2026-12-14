import { Injectable } from '@nestjs/common';
import type { BillerCall, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class BillerCallRepository {
  abstract append(call: BillerCall): Promise<BillerCall>;
  abstract findByPayment(paymentRef: string): Promise<BillerCall[]>;
  abstract findById(id: string): Promise<BillerCall | null>;
  abstract findMany(args?: Prisma.BillerCallFindManyArgs): Promise<BillerCall[]>;
  abstract create(data: Prisma.BillerCallCreateInput): Promise<BillerCall>;
}

@Injectable()
export class PrismaBillerCallRepository extends BillerCallRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  append(call: BillerCall): Promise<BillerCall> {
    return this.prisma.billerCall.create({ data: call });
  }

  findByPayment(paymentRef: string): Promise<BillerCall[]> {
    return this.prisma.billerCall.findMany({
      where: { paymentRef },
      orderBy: { attemptedAt: 'asc' },
    });
  }

  findById(id: string): Promise<BillerCall | null> {
    return this.prisma.billerCall.findUnique({ where: { callId: id } });
  }
  findMany(args?: Prisma.BillerCallFindManyArgs): Promise<BillerCall[]> {
    return this.prisma.billerCall.findMany(args);
  }

  create(data: Prisma.BillerCallCreateInput): Promise<BillerCall> {
    return this.prisma.billerCall.create({ data });
  }
}
