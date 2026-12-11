import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { Kafka, Producer } from 'kafkajs';
import { BrokerMessage, OutboxPublisher } from './outbox-publisher.port';

/**
 * Kafka producer. Connecting is lazy so S3 boots and reports health while the
 * broker is down; a failed publish leaves the outbox row pending for retry.
 */
@Injectable()
export class KafkaOutboxPublisher extends OutboxPublisher implements OnModuleDestroy {
  private readonly kafka: Kafka;
  private producerClient?: Producer;

  constructor(config: ConfigService) {
    super();
    this.kafka = new Kafka({
      clientId: config.get<string>('kafkaClientId') ?? 'paylink',
      brokers: config.get<string[]>('kafkaBrokers') ?? ['localhost:9092'],
    });
  }

  async publish(message: BrokerMessage): Promise<void> {
    this.producerClient ??= this.kafka.producer();
    await this.producerClient.connect();
    await this.producerClient.send({
      topic: message.topic,
      messages: [
        {
          key: message.key,
          value: JSON.stringify(message.value),
          headers: message.headers,
        },
      ],
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.producerClient?.disconnect();
  }
}
