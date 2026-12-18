/**
 * Opaque handle for one local S3 transaction.
 *
 * Repositories and transaction-aware adapters unwrap it; application services
 * only pass it around. This keeps Prisma types out of the service layer while
 * letting one flow commit its state, history, audit and outbox together.
 */
export class PaymentTransaction {
  constructor(readonly handle: unknown) {}
}

export abstract class PaymentUnitOfWork {
  abstract run<T>(work: (transaction: PaymentTransaction) => Promise<T>): Promise<T>;
}
