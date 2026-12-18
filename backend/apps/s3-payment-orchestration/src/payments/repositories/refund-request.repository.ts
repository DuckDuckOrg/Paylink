import { Injectable } from '@nestjs/common';
import type { RefundRequest } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Read model for the refund state attached to a payment. */
@Injectable()
export class RefundRequestRepository {
  constructor(private readonly prisma: PrismaService) {}

  findLatestForPayment(paymentRef: string): Promise<RefundRequest | null> {
    return this.prisma.refundRequest.findFirst({
      where: { paymentRef },
      orderBy: { requestedAt: 'desc' },
    });
  }

  findById(refundRequestId: string): Promise<RefundRequest | null> {
    return this.prisma.refundRequest.findUnique({ where: { refundRequestId } });
  }
}
