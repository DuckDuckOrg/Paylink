import type { ActorType, LedgerAccount, Prisma } from '@prisma/client';

export interface WalletLinesCursor {
  occurredAt: Date;
  lineId: string;
}

export interface WalletLinesQuery {
  walletId: string;
  from?: Date;
  to?: Date;
  type?: string;
  limit: number;
  cursor?: WalletLinesCursor;
}

export interface WalletLineView {
  ledgerLineId: string;
  transactionType: string;
  direction: string;
  effect: string;
  amountEgp: string;
  paymentRef: string | null;
  occurredAt: Date;
}

export interface WalletLinePage {
  items: WalletLineView[];
  nextCursor: WalletLinesCursor | null;
}

export interface DerivedBalance {
  availableEgp: string;
  heldEgp: string;
  sourcePosition: bigint;
  rebuiltAt: Date;
}

export interface PostTopUpInput {
  reference: string;
  amountEgp: string;
  actorType: ActorType;
  actorId: string;
  auditId: string;
  occurredAt: Date;
  debitLedgerAccountId: string;
  creditLedgerAccountId: string;
}

export interface PostedTopUp {
  transactionId: string;
  debitLineId: string;
  debitSequenceNo: bigint;
  creditLineId: string;
  creditSequenceNo: bigint;
}

/** Ledger reads and immutable double-entry posting. */
export abstract class LedgerRepository {
  abstract findWalletAccount(
    walletId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<LedgerAccount | null>;
  abstract ensureCardClearingAccount(tx: Prisma.TransactionClient): Promise<LedgerAccount>;
  abstract postTopUp(input: PostTopUpInput, tx: Prisma.TransactionClient): Promise<PostedTopUp>;
  abstract getBalances(walletId: string, tx?: Prisma.TransactionClient): Promise<DerivedBalance>;
  abstract listWalletLines(query: WalletLinesQuery): Promise<WalletLinePage>;
}
