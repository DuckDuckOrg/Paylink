import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { MessageBrokerPort } from '../../messaging/message-broker.port';
import { OutboxPoller } from '../outbox-poller.service';
import { OutboxService } from '../outbox-service.service';

/**
 * Publishes pending outbox rows to the broker. At-least-once: a crash after
 * publish and before the acknowledgement republishes, so consumers must
 * deduplicate by the `eventId` header.
 */
@Injectable()
export class OutboxRelayWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly topic: string;
  private readonly enabled: boolean;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly poller: OutboxPoller,
    private readonly broker: MessageBrokerPort,
    private readonly outbox: OutboxService,
    config: ConfigService,
  ) {
    const topics = config.get<Record<string, string>>('kafkaTopics');
    this.topic = topics?.notifications ?? 'paylink.notifications';
    this.enabled = config.get<boolean>('outboxRelayEnabled') ?? true;
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) {
      return;
    }
    this.timer = setInterval(() => {
      void this.relayOnce().catch(() => undefined);
    }, 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  async relayOnce(limit = 50): Promise<number> {
    const events = await this.poller.nextBatch(limit);
    let published = 0;

    for (const event of events) {
      try {
        await this.broker.publish({
          topic: this.topic,
          key: event.aggregateId,
          value: event.payload,
          headers: { eventId: event.eventId, eventType: event.eventType },
        });
        await this.outbox.markPublished(event.eventId);
        published += 1;
      } catch {
        await this.outbox.markAttempt(event.eventId, event.attempts + 1);
      }
    }

    return published;
  }
}
