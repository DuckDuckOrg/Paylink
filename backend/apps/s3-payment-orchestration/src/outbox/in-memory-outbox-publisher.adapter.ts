import { Injectable } from '@nestjs/common';
import { BrokerMessage, OutboxPublisher } from './outbox-publisher.port';

/** Local/test publisher. It records messages instead of sending them. */
@Injectable()
export class InMemoryOutboxPublisher extends OutboxPublisher {
  readonly published: BrokerMessage[] = [];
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
