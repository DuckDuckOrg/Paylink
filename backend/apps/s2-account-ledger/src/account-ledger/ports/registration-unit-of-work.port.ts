import type { Prisma } from '@prisma/client';

/** One S2-local transaction. Never spans services. */
export abstract class RegistrationUnitOfWork {
  abstract run<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>;
}
