import { Injectable } from '@nestjs/common';
import { withTransactionRetry } from '@paylink/platform';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { PaymentTransaction, PaymentUnitOfWork } from '../unit-of-work.port';

/** Concrete transaction handle. Only the persistence layer unwraps it. */
export class PrismaPaymentTransaction extends PaymentTransaction {
  constructor(readonly client: Prisma.TransactionClient) {
    super(client);
  }
}

@Injectable()
export class PrismaPaymentUnitOfWork extends PaymentUnitOfWork {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  run<T>(work: (transaction: PaymentTransaction) => Promise<T>): Promise<T> {
    // A money transaction retries serialization failures, deadlocks, lock
    // timeouts and Prisma P2034; the callback is pure local database work, so
    // replaying it cannot repeat an external effect.
    return withTransactionRetry(() =>
      this.prisma.$transaction((client) => work(new PrismaPaymentTransaction(client))),
    );
  }
}

/** The transaction's client when one is open, otherwise the root client. */
export function clientFor(
  prisma: PrismaService,
  transaction?: PaymentTransaction,
): PrismaService | Prisma.TransactionClient {
  return transaction instanceof PrismaPaymentTransaction ? transaction.client : prisma;
}
