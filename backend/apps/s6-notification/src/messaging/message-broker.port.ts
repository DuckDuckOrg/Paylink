/** One message handed to the broker. The broker owns delivery; callers own the payload. */
export interface BrokerMessage {
  topic: string;
  /** Partition key: keep every event of one aggregate ordered. */
  key: string;
  value: unknown;
  headers?: Record<string, string>;
}

export interface ConsumedMessage {
  topic: string;
  key: string;
  value: unknown;
  headers: Record<string, string>;
}

export type MessageHandler = (message: ConsumedMessage) => Promise<void>;

/**
 * Async communication boundary. Services publish here; they never call each
 * other's consumers. Kafka is the production adapter; tests use the in-memory one.
 */
export abstract class MessageBrokerPort {
  abstract publish(message: BrokerMessage): Promise<void>;
}

/** Consumer side. The group id is fixed per service/topic pair. */
export abstract class MessageConsumerPort {
  abstract subscribe(topic: string, groupId: string, handler: MessageHandler): Promise<void>;
  abstract disconnect(): Promise<void>;
}
