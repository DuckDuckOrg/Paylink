import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import type { Prisma } from '@prisma/client';
import { PaymentAnalyticsRepository } from '../repositories/payment-analytics.repository';
import { ConsumedMessage, MessageConsumerPort } from '../../messaging/message-broker.port';

const CONSUMER = 's7-reconciliation';

/**
 * Biller ids are canonical lowercase UUIDs. A producer that writes uppercase
 * would otherwise be invisible to the JSON path filter on read.
 */
const canonicalPayload = (value: Prisma.InputJsonValue): Prisma.InputJsonValue => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value;
  }
  const billerId = value['billerId'];
  return typeof billerId === 'string' ? { ...value, billerId: billerId.toLowerCase() } : value;
};

/**
 * Builds S7's own read model from the payment topic. A redelivered event is
 * skipped by the `(eventId, consumer)` claim inside the append transaction, so
 * the projection never counts a payment twice.
 */
@Injectable()
export class ReconProjectionConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReconProjectionConsumer.name);
  private readonly topic: string;
  private readonly enabled: boolean;

  constructor(
    private readonly consumer: MessageConsumerPort,
    private readonly repository: PaymentAnalyticsRepository,
    config: ConfigService,
  ) {
    const topics = config.get<Record<string, string>>('kafkaTopics');
    this.topic = topics?.payments ?? 'paylink.payments';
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

    const occurredAt = message.headers.occurredAt
      ? new Date(message.headers.occurredAt)
      : new Date();
    await this.repository.appendOnce(
      {
        aggregateType: message.headers.aggregateType ?? 'Payment',
        aggregateId: message.headers.aggregateId ?? message.key,
        eventId,
        eventType: message.headers.eventType ?? 'payment.event',
        payload: canonicalPayload((message.value ?? {}) as Prisma.InputJsonValue),
        occurredAt: Number.isNaN(occurredAt.getTime()) ? new Date() : occurredAt,
        asOf: new Date(),
      },
      CONSUMER,
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.consumer.disconnect();
  }
}
