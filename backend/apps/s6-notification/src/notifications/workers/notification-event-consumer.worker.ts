import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { ConfigService } from '@paylink/platform';
import { ConsumedMessage, MessageConsumerPort } from '../../messaging/message-broker.port';
import { EventDedupeCache } from '../ports/event-dedupe-cache.port';
import { NotificationEventRepository } from '../repositories/notification-event.repository';

const CONSUMER = 's6-notification';

/**
 * Consumes payment results and creates one notification task per event.
 * Dedupe is two-layer: the Redis cache skips known ids, the transaction in
 * `handleOnce` settles the race between two replicas.
 */
@Injectable()
export class NotificationEventConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(NotificationEventConsumer.name);
  private readonly topic: string;
  private readonly enabled: boolean;

  constructor(
    private readonly consumer: MessageConsumerPort,
    private readonly events: NotificationEventRepository,
    private readonly cache: EventDedupeCache,
    config: ConfigService,
  ) {
    const topics = config.get<Record<string, string>>('kafkaTopics');
    this.topic = topics?.paymentResults ?? 'paylink.payment-results';
    this.enabled = config.get<boolean>('eventsConsumerEnabled') ?? true;
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    await this.consumer.subscribe(this.topic, CONSUMER, (message) => this.handle(message));
    this.logger.log(`consuming ${this.topic} as ${CONSUMER}`);
  }

  async handle(message: ConsumedMessage): Promise<void> {
    const eventId = message.headers.eventId;
    if (!eventId) {
      return;
    }
    if (await this.cache.seen(eventId)) {
      return;
    }

    const payload = (message.value ?? {}) as Record<string, unknown>;
    const paymentRef = typeof payload.paymentRef === 'string' ? payload.paymentRef : undefined;
    const state = typeof payload.state === 'string' ? payload.state : undefined;
    // shortcut: payment-result payload has no owner field yet, so ownerId stays null; set it from payload.customerId when S3 publishes it.
    const customerId =
      typeof payload.customerId === 'string' && isUUID(payload.customerId)
        ? payload.customerId
        : null;
    await this.events.handleOnce(eventId, CONSUMER, {
      ...(paymentRef ? { paymentRef } : {}),
      ownerId: customerId,
      eventKey: state ? `payment.result.${state}` : 'payment.result',
      channel: 'SMS',
      dedupKey: `${eventId}:SMS`,
      status: 'PENDING',
      nextDueAt: new Date(),
    });
    // Once the durable row exists (created now or earlier), the cache may skip
    // the next delivery. A thrown transaction never reaches this line.
    await this.cache.remember(eventId);
  }
}
