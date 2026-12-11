import { Injectable } from '@nestjs/common';
import { ConsumedMessage, MessageConsumerPort, MessageHandler } from './message-broker.port';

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
