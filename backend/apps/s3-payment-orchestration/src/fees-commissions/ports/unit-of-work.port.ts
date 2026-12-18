/** Opaque handle for one local S3 fee-admin transaction. */
export class FeesTransaction {
  constructor(readonly handle: unknown) {}
}

export abstract class UnitOfWork {
  abstract run<T>(work: (transaction: FeesTransaction) => Promise<T>): Promise<T>;
}
