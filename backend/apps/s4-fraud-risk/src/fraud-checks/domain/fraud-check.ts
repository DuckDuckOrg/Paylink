export interface PaymentFraudContext {
  customerId: string;
  subjectType: 'CUSTOMER' | 'AGENT';
  subjectId: string;
  verificationTier: 'BASIC' | 'VERIFIED';
  amountEgp: string;
  totalEgp: string;
  paymentRef: string;
  occurredAt?: Date;
}

export interface FilterResult {
  allowed: boolean;
  code?: string;
  reason?: string;
}

export type FraudDecision = FilterResult;
