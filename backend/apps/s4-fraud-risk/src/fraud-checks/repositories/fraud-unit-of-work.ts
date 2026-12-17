import { Injectable } from '@nestjs/common';
import { withTransactionRetry } from '@paylink/platform';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { FraudTransaction, UnitOfWork } from '../ports/unit-of-work.port';

/** Concrete transaction handle. Only the persistence layer unwraps it. */
export class PrismaFraudTransaction extends FraudTransaction {
  constructor(readonly client: Prisma.TransactionClient) {
    super(client);
  }
}

@Injectable()
export class PrismaFraudUnitOfWork extends UnitOfWork {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  run<T>(work: (transaction: FraudTransaction) => Promise<T>): Promise<T> {
    // Retry serialization/deadlock/lock conflicts; the work re-reads state.
    return withTransactionRetry(() =>
      this.prisma.$transaction((client) => work(new PrismaFraudTransaction(client))),
    );
  }
}

/** The transaction's client when one is open, otherwise the root client. */
export function clientFor(
  prisma: PrismaService,
  transaction?: FraudTransaction,
): PrismaService | Prisma.TransactionClient {
  return transaction instanceof PrismaFraudTransaction ? transaction.client : prisma;
}
