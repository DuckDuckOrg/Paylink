export interface ConsumedMessage {
  topic: string;
  key: string;
  value: unknown;
  headers: Record<string, string>;
}

export type MessageHandler = (message: ConsumedMessage) => Promise<void>;

/** Consumer side. The group id is fixed per service/topic pair. */
export abstract class MessageConsumerPort {
  abstract subscribe(topic: string, groupId: string, handler: MessageHandler): Promise<void>;
  abstract disconnect(): Promise<void>;
}
