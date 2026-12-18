export interface PaymentContext {
  customerId: string;
  walletId: string;
  billerId: string;
  amountEgp: string;
  attemptId: string;
  occurredAt: Date;
}

export interface FraudDecision {
  allowed: boolean;
  reasonCode?: string;
  reason?: string;
}

/**
 * S4 owns velocity, limits and the daily allowance. S3 asks once per attempt
 * and never reads `s4_fraud` tables.
 */
export abstract class FraudCheckPort {
  abstract check(context: PaymentContext): Promise<FraudDecision>;
}
