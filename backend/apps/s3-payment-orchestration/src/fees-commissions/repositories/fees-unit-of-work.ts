import { Injectable } from '@nestjs/common';
import { withTransactionRetry } from '@paylink/platform';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { FeesTransaction, UnitOfWork } from '../ports/unit-of-work.port';

@Injectable()
export class PrismaFeesUnitOfWork extends UnitOfWork {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  run<T>(work: (transaction: FeesTransaction) => Promise<T>): Promise<T> {
    return withTransactionRetry(() =>
      this.prisma.$transaction((client) => work(new FeesTransaction(client))),
    );
  }
}

/** The transaction client when one is open, otherwise the root client. */
export function clientFor(
  prisma: PrismaService,
  transaction?: FeesTransaction,
): PrismaService | Prisma.TransactionClient {
  return transaction ? (transaction.handle as Prisma.TransactionClient) : prisma;
}
