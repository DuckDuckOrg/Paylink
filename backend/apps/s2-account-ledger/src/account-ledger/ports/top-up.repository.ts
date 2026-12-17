import type {
  Agent,
  LedgerAccount,
  Prisma,
  TopUp,
  TopUpSource,
  Wallet,
  WalletBalanceProjection,
} from '@prisma/client';

export interface LockedWallet {
  wallet: Wallet;
  ownerStatus: 'ACTIVE' | 'BLOCKED';
  ledgerAccount: LedgerAccount | null;
  projection: WalletBalanceProjection | null;
}

export interface LockedAgentFloat {
  agent: Agent;
  wallet: Wallet;
  ledgerAccount: LedgerAccount | null;
  projection: WalletBalanceProjection | null;
}

export interface ProjectionValues {
  availableEgp: Prisma.Decimal;
  heldEgp: Prisma.Decimal;
  sourcePosition: bigint;
  rebuiltAt: Date;
}

export interface CreateTopUpInput {
  topUpId: string;
  walletId: string;
  source: TopUpSource;
  amountEgp: string;
  ledgerTransactionId: string;
  createdAt: Date;
}

/** Wallet, agent and top-up rows owned by S2. */
export abstract class TopUpRepository {
  abstract findWallet(
    walletId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<LockedWallet | null>;
  abstract lockWallet(walletId: string, tx: Prisma.TransactionClient): Promise<LockedWallet | null>;
  abstract lockAgentFloat(
    agentId: string,
    tx: Prisma.TransactionClient,
  ): Promise<LockedAgentFloat | null>;
  abstract upsertProjection(
    walletId: string,
    values: ProjectionValues,
    tx: Prisma.TransactionClient,
  ): Promise<WalletBalanceProjection>;
  abstract createTopUp(input: CreateTopUpInput, tx: Prisma.TransactionClient): Promise<TopUp>;
  abstract findTopUpByLedgerTransaction(
    ledgerTransactionId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<TopUp | null>;
  abstract frozenNoticeExists(
    idempotencyId: string,
    tx: Prisma.TransactionClient,
  ): Promise<boolean>;
}
