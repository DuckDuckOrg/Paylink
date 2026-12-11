import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class RefundRequestRepository {
  abstract findById(id: string): Promise<unknown>;
}

@Injectable()
export class PrismaRefundRequestRepository extends RefundRequestRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findById(id: string): Promise<unknown> {
    const model = (
      this.prisma as unknown as Record<
        string,
        { findUnique?: (args: { where: { id: string } }) => Promise<unknown> }
      >
    ).refundRequest;
    return model?.findUnique ? model.findUnique({ where: { id } }) : null;
  }
}
