export interface LedgerStepCommand {
  sagaId: string;
  step: string;
  paymentRef: string;
  walletId?: string;
  amountEgp?: string;
  feeEgp?: string;
  commissionEgp?: string;
  businessDate?: string;
}

export type LedgerStepStatus = 'DONE' | 'REFUSED' | 'UNKNOWN';

export interface LedgerStepResult {
  status: LedgerStepStatus;
  ledgerTransactionId?: string;
  reason?: string;
}

/**
 * S2 owns ledger lines, the balance projection and the daily allowance.
 * Every call carries `(sagaId, step)` and is idempotent on that pair: a retry
 * returns the stored acknowledgement instead of moving money twice.
 */
export abstract class LedgerPort {
  abstract holdFunds(command: LedgerStepCommand): Promise<LedgerStepResult>;
  abstract settleHold(command: LedgerStepCommand): Promise<LedgerStepResult>;
  abstract releaseHold(command: LedgerStepCommand): Promise<LedgerStepResult>;
  /** Named compensation for a partially posted settlement. */
  abstract reverseSettle(command: LedgerStepCommand): Promise<LedgerStepResult>;

  /** Reads the acknowledgement after a timeout; null means nothing committed. */
  abstract readStep(sagaId: string, step: string): Promise<LedgerStepResult | null>;
}
