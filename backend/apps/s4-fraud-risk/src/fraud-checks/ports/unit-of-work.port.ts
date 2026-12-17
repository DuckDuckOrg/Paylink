/**
 * Opaque handle for one local S4 transaction.
 *
 * Repositories unwrap it; the application service only passes it around so the
 * rule, its audit record and the idempotency completion commit together
 * without Prisma types leaking into the service layer.
 */
export class FraudTransaction {
  constructor(readonly handle: unknown) {}
}

export abstract class UnitOfWork {
  abstract run<T>(work: (transaction: FraudTransaction) => Promise<T>): Promise<T>;
}
