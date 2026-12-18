import { Money } from '@paylink/platform';
import type { Quote } from '@prisma/client';

export interface QuoteCommand {
  billerId: string;
  billerServiceId: string;
  customerId: string;
  amount: Money;
  payloadHash: string;
  at: Date;
}

/**
 * The one boundary that turns a bill amount into a locked quote. It resolves
 * the effective fee rule and promotion at `at` and persists amount, fee,
 * total, rule version and promotion together.
 */
export abstract class FeesCommissionsPort {
  abstract quote(command: QuoteCommand): Promise<Quote>;
  abstract calculateCommission(fee: Money, agentId: string): Promise<Money>;
}
