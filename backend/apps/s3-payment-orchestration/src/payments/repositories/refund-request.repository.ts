import { Injectable } from '@nestjs/common';
import type { RefundRequest } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/**
 * Read-only view of refund requests for the payment detail. Writing a request
 * or a decision belongs to S3-4.
 */
export abstract class RefundRequestRepository {
  abstract findByPayment(paymentRef: string): Promise<RefundRequest[]>;
}

@Injectable()
export class PrismaRefundRequestRepository extends RefundRequestRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findByPayment(paymentRef: string): Promise<RefundRequest[]> {
    return this.prisma.refundRequest.findMany({
      where: { paymentRef },
      orderBy: { requestedAt: 'desc' },
    });
  }
}
