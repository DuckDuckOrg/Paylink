import type { ActorType, Prisma, VerificationTier } from '@prisma/client';

export interface CustomerWalletContext {
  customerId: string;
  walletId: string;
  verificationTier: VerificationTier;
  accountStatus: 'ACTIVE' | 'BLOCKED';
  walletStatus: 'ACTIVE' | 'FROZEN';
}

export interface PlaceHoldInput {
  sagaId: string;
  step: string;
  paymentRef: string;
  walletId: string;
  amountEgp: string;
  actorType: ActorType;
  actorId: string;
  reason?: string;
}

export interface PlaceHoldResult {
  holdId: string;
  walletId: string;
  ledgerTransactionId: string;
  amountEgp: string;
}

export interface SettleHoldInput {
  sagaId: string;
  step: string;
  paymentRef: string;
  principalEgp: string;
  feeEgp: string;
  commissionEgp: string;
  actorType: ActorType;
  actorId: string;
}

export interface SettleHoldResult {
  settlementId: string;
  ledgerTransactionId: string;
}

export interface ReleaseHoldInput {
  sagaId: string;
  step: string;
  paymentRef: string;
  refundId: string;
  reason?: string;
  actorType: ActorType;
  actorId: string;
}

export interface ReleaseHoldResult {
  releaseId: string;
  ledgerTransactionId: string;
}

export interface HoldStatusView {
  holdId: string;
  paymentRef: string;
  status: 'ACTIVE' | 'RELEASED' | 'SETTLED';
  amountEgp: string;
}

export abstract class HoldLedgerRepository {
  abstract findCustomerWalletContext(
    customerId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerWalletContext | null>;

  abstract getHoldStatus(
    paymentRef: string,
    tx?: Prisma.TransactionClient,
  ): Promise<HoldStatusView | null>;

  abstract placeHold(input: PlaceHoldInput, tx: Prisma.TransactionClient): Promise<PlaceHoldResult>;

  abstract settleHold(
    input: SettleHoldInput,
    tx: Prisma.TransactionClient,
  ): Promise<SettleHoldResult>;

  abstract releaseHold(
    input: ReleaseHoldInput,
    tx: Prisma.TransactionClient,
  ): Promise<ReleaseHoldResult>;
}
