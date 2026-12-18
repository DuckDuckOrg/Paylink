export interface ReserveAllowanceCommand {
  customerId: string;
  verificationTier: 'BASIC' | 'VERIFIED';
  amountEgp: string;
  totalEgp: string;
  paymentRef: string;
  occurredAt: string;
}

export interface ReserveAllowanceResult {
  allowed: boolean;
  code?: 'PAYMENT_LIMIT_EXCEEDED';
  reason?: string;
  businessDate: string;
  limitRuleId?: string;
}

export interface ReleaseAllowanceCommand {
  customerId: string;
  businessDate: string;
  totalEgp: string;
}

export abstract class FraudCheckPort {
  abstract reserveAllowance(command: ReserveAllowanceCommand): Promise<ReserveAllowanceResult>;
  abstract releaseAllowance(command: ReleaseAllowanceCommand): Promise<void>;
}
