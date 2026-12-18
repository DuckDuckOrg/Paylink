import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { isPaymentResultEvent } from '@paylink/platform';
import { isUUID } from 'class-validator';
import { ConfigService } from '@paylink/platform';
import { ConsumedMessage, MessageConsumerPort } from '../../messaging/message-broker.port';
import { EventDedupeCache } from '../ports/event-dedupe-cache.port';
import { NotificationEventRepository } from '../repositories/notification-event.repository';

const CONSUMER = 's6-notification';
/** FR-22: both channels per event, each deduplicated independently. */
const CHANNELS = ['SMS', 'PUSH'] as const;
/** Fallback when an older producer sends no eventType header. */
const NOTIFIABLE_STATES = new Set(['COMPLETED', 'FAILED', 'PENDINGBATCH', 'UNKNOWN', 'REFUNDED']);

/**
 * Consumes payment results and creates one notification task per channel.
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

    const payload = (message.value ?? {}) as Record<string, unknown>;
    const eventType = message.headers.eventType;
    const state = typeof payload.state === 'string' ? payload.state : undefined;
    // The topic carries only customer-visible outcomes. Ignore anything else
    // (analytics snapshots, holds, dispatches) so a routing mistake cannot spam.
    const notifiable =
      isPaymentResultEvent(eventType ?? '') ||
      (eventType === undefined && state !== undefined && NOTIFIABLE_STATES.has(state));
    if (!notifiable) {
      return;
    }
    const paymentRef = typeof payload.paymentRef === 'string' ? payload.paymentRef : undefined;
    if (!paymentRef) {
      return;
    }
    if (await this.cache.seen(eventId)) {
      return;
    }

    const customerId =
      typeof payload.customerId === 'string' && isUUID(payload.customerId)
        ? payload.customerId
        : null;
    if (!customerId) {
      // Delivery still works without an owner, but the customer list filters by
      // owner. S3 sends customerId on every payment transition.
      this.logger.warn(`s6.payment_result_without_owner eventId=${eventId}`);
    }

    for (const channel of CHANNELS) {
      await this.events.handleOnce(eventId, `${CONSUMER}:${channel.toLowerCase()}`, {
        paymentRef,
        ownerId: customerId,
        eventKey: state ? `payment.result.${state}` : 'payment.result',
        channel,
        dedupKey: `${eventId}:${channel}`,
        status: 'PENDING',
        nextDueAt: new Date(),
      });
    }
    // Once the durable rows exist (created now or earlier), the cache may skip
    // the next delivery. A thrown transaction never reaches this line.
    await this.cache.remember(eventId);
  }
}
