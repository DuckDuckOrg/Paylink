/**
 * Opaque handle for one local S1 transaction.
 *
 * Repositories and transaction-aware adapters unwrap it; application services
 * only pass it around. This keeps Prisma types out of the service layer while
 * letting one flow commit its state, audit and outbox rows together.
 */
export class AuthTransaction {
  constructor(readonly handle: unknown) {}
}

export abstract class UnitOfWork {
  abstract run<T>(work: (transaction: AuthTransaction) => Promise<T>): Promise<T>;
}
