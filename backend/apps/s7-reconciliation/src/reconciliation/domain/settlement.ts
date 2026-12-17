import type { Money } from '@paylink/platform';

/** Normalized outcome of one settlement line, independent of the biller format. */
export type SettlementOutcome = 'SUCCESS' | 'FAILED' | 'PENDING' | 'UNKNOWN';

/** A settlement file handed to S7 by the external file drop. */
export interface SettlementFile {
  fileName: string;
  billerId: string;
  /** Biller code used to pick the format adapter, e.g. NETCO. */
  billerCode: string;
  /** Cairo business day as a UTC-midnight date. */
  businessDate: Date;
  content: string;
  /** Optional SHA-256 hex of `content`; when present it must match. */
  checksum?: string;
}

/** One line of a biller settlement file. */
export interface SettlementLine {
  lineNo: number;
  paymentRef: string | null;
  amountEgp: Money;
  /** Raw biller status, kept for audit of the normalized outcome. */
  status: string;
  outcome: SettlementOutcome;
  billerReference?: string | null;
}

/** S7's own projection of one payment, never read from another service's schema. */
export interface PaymentSnapshot {
  paymentRef: string;
  state: string;
  amountEgp: Money;
  feeEgp: Money;
  billerReference?: string | null;
}
