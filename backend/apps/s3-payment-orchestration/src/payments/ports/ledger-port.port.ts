export interface CustomerWalletContext {
  customerId: string;
  walletId: string;
  verificationTier: 'BASIC' | 'VERIFIED';
  accountStatus: 'ACTIVE' | 'BLOCKED';
  walletStatus: 'ACTIVE' | 'FROZEN';
}

export interface PlaceHoldCommand {
  sagaId: string;
  step: string;
  paymentRef: string;
  walletId: string;
  amountEgp: string;
  actorType: 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';
  actorId: string;
  reason?: string;
}

export interface PlaceHoldResult {
  holdId: string;
  walletId: string;
  ledgerTransactionId: string;
}

export interface SettleHoldCommand {
  sagaId: string;
  step: string;
  paymentRef: string;
  principalEgp: string;
  feeEgp: string;
  commissionEgp: string;
  actorType: 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';
  actorId: string;
}

export interface SettleHoldResult {
  settlementId: string;
  ledgerTransactionId: string;
}

export interface ReleaseHoldCommand {
  sagaId: string;
  step: string;
  paymentRef: string;
  refundId: string;
  reason?: string;
  actorType: 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';
  actorId: string;
}

export interface ReleaseHoldResult {
  releaseId: string;
  ledgerTransactionId: string;
}

export interface HoldStatus {
  holdId: string;
  paymentRef: string;
  status: 'ACTIVE' | 'RELEASED' | 'SETTLED';
  amountEgp: string;
}

export abstract class LedgerPort {
  abstract getWalletContext(customerId: string): Promise<CustomerWalletContext | null>;
  abstract getHoldStatus(paymentRef: string): Promise<HoldStatus | null>;
  abstract placeHold(command: PlaceHoldCommand): Promise<PlaceHoldResult>;
  abstract settleHold(command: SettleHoldCommand): Promise<SettleHoldResult>;
  abstract releaseHold(command: ReleaseHoldCommand): Promise<ReleaseHoldResult>;
}
