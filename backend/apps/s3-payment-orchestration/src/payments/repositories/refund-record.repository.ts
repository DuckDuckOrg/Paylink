import { Injectable } from '@nestjs/common';
import type { Prisma, RefundRecord } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentTransaction } from '../unit-of-work.port';
import { clientFor } from './prisma-unit-of-work';

/**
 * The audit-only record of a released hold. A `Failed` payment is settled by
 * its release, not by a refund; this row is evidence, never a second credit.
 */
export abstract class RefundRecordRepository {
  abstract create(
    data: Prisma.RefundRecordUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<RefundRecord>;
  abstract findByPayment(paymentRef: string): Promise<RefundRecord[]>;
}

@Injectable()
export class PrismaRefundRecordRepository extends RefundRecordRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  create(
    data: Prisma.RefundRecordUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<RefundRecord> {
    return clientFor(this.prisma, transaction).refundRecord.create({ data });
  }

  findByPayment(paymentRef: string): Promise<RefundRecord[]> {
    return this.prisma.refundRecord.findMany({
      where: { paymentRef },
      orderBy: [{ createdAt: 'asc' }, { refundId: 'asc' }],
    });
  }
}
