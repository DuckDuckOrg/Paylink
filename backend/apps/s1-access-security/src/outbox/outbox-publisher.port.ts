/** One message handed to the broker. The producer owns the payload. */
export interface BrokerMessage {
  topic: string;
  key: string;
  value: unknown;
  headers?: Record<string, string>;
}

/** Producer-side async boundary. S1 publishes through its own outbox only. */
export abstract class OutboxPublisher {
  abstract publish(message: BrokerMessage): Promise<void>;
}
