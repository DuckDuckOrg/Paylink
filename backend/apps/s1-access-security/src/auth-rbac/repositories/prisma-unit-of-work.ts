import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuthTransaction, UnitOfWork } from '../ports/unit-of-work.port';

/** Concrete transaction handle. Only the persistence layer unwraps it. */
export class PrismaAuthTransaction extends AuthTransaction {
  constructor(readonly client: Prisma.TransactionClient) {
    super(client);
  }
}

@Injectable()
export class PrismaUnitOfWork extends UnitOfWork {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  run<T>(work: (transaction: AuthTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((client) => work(new PrismaAuthTransaction(client)));
  }
}

/** The transaction's client when one is open, otherwise the root client. */
export function clientFor(
  prisma: PrismaService,
  transaction?: AuthTransaction,
): PrismaService | Prisma.TransactionClient {
  return transaction instanceof PrismaAuthTransaction ? transaction.client : prisma;
}
