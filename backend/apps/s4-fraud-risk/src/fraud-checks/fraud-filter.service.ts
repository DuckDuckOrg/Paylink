import type { PaymentFraudContext, FilterResult } from './domain/fraud-check';

/** One ordered check in the fraud pipeline. */
export abstract class FraudFilter {
  abstract order(): number;
  abstract apply(context: PaymentFraudContext): Promise<FilterResult>;
}
