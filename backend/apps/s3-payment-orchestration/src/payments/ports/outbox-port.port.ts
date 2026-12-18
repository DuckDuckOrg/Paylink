import type { PaymentTransaction } from '../unit-of-work.port';

export interface OutboxAppendInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  occurredAt?: Date;
}

/**
 * Appends to S3's own outbox inside the business transaction. Delivery is the
 * relay worker's job; the payment commit never waits for Kafka.
 */
export abstract class OutboxPort {
  abstract append(input: OutboxAppendInput, transaction?: PaymentTransaction): Promise<void>;
}
