import { Injectable } from '@nestjs/common';
import {
  BrokerMessage,
  ConsumedMessage,
  MessageBrokerPort,
  MessageConsumerPort,
  MessageHandler,
} from './message-broker.port';

/** Local/test adapter. It records messages instead of sending them. */
@Injectable()
export class InMemoryMessageBroker extends MessageBrokerPort {
  readonly published: BrokerMessage[] = [];
  /** When set, the next publish rejects, exercising the retry path. */
  failNext?: Error;

  async publish(message: BrokerMessage): Promise<void> {
    if (this.failNext) {
      const error = this.failNext;
      this.failNext = undefined;
      throw error;
    }
    this.published.push(message);
  }
}

/** Test consumer: the test calls `deliver` to push a message through the handler. */
@Injectable()
export class InMemoryMessageConsumer extends MessageConsumerPort {
  readonly subscriptions: Array<{ topic: string; groupId: string }> = [];
  private handler?: MessageHandler;

  async subscribe(topic: string, groupId: string, handler: MessageHandler): Promise<void> {
    this.subscriptions.push({ topic, groupId });
    this.handler = handler;
  }

  async deliver(message: ConsumedMessage): Promise<void> {
    await this.handler?.(message);
  }

  async disconnect(): Promise<void> {
    this.handler = undefined;
  }
}
