import type { ActorType, Prisma } from '@prisma/client';

export interface WalletCreditInput {
  /** Unique key for this credit; a retry returns the first ledger transaction. */
  idempotencyKey: string;
  paymentRef: string;
  actorType: ActorType;
  actorId: string;
}

export interface WalletCreditResult {
  ledgerTransactionId: string;
}

/** Credits a settled payment back to the customer wallet exactly once. */
export abstract class WalletCreditRepository {
  abstract credit(
    input: WalletCreditInput,
    tx: Prisma.TransactionClient,
  ): Promise<WalletCreditResult>;
}
