/** One message handed to the broker. The producer owns the payload. */
export interface BrokerMessage {
  topic: string;
  /** Partition key: keep every event of one aggregate ordered. */
  key: string;
  value: unknown;
  headers?: Record<string, string>;
}

/**
 * Producer-side async boundary. S3 publishes through its own outbox; it never
 * calls another service. Kafka is the production adapter.
 */
export abstract class OutboxPublisher {
  abstract publish(message: BrokerMessage): Promise<void>;
}
