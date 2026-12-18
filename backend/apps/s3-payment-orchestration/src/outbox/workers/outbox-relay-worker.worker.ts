import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService, isPaymentResultEvent } from '@paylink/platform';
import { OutboxPoller } from '../outbox-poller.service';
import { OutboxPublisher } from '../outbox-publisher.port';
import { OutboxService } from '../outbox-service.service';

/**
 * Publishes S3's pending outbox rows to Kafka. At-least-once: a crash after
 * publish and before the acknowledgement republishes, so consumers deduplicate
 * by the `eventId` header.
 */
@Injectable()
export class OutboxRelayWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly topic: string;
  private readonly resultTopic: string;
  private readonly enabled: boolean;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly poller: OutboxPoller,
    private readonly publisher: OutboxPublisher,
    private readonly outbox: OutboxService,
    config: ConfigService,
  ) {
    const topics = config.get<Record<string, string>>('kafkaTopics');
    this.topic = topics?.payments ?? 'paylink.payments';
    this.resultTopic = topics?.paymentResults ?? 'paylink.payment-results';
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
        const message = {
          key: event.aggregateId,
          value: event.payload,
          headers: {
            eventId: event.eventId,
            eventType: event.eventType,
            aggregateType: event.aggregateType,
            aggregateId: event.aggregateId,
            occurredAt: event.occurredAt.toISOString(),
          },
        };
        // S7 analytics needs every event on `payments`; S6 needs only customer
        // results on `payment-results`. Publish both before marking the row.
        const topics = isPaymentResultEvent(event.eventType)
          ? [this.topic, this.resultTopic]
          : [this.topic];
        for (const topic of topics) {
          await this.publisher.publish({ topic, ...message });
        }
        await this.outbox.markPublished(event.eventId);
        published += 1;
      } catch {
        await this.outbox.markAttempt(event.eventId, event.attempts + 1);
      }
    }

    return published;
  }
}
