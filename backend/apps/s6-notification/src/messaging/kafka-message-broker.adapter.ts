import { Injectable } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { Consumer, Kafka, Producer } from 'kafkajs';
import {
  BrokerMessage,
  ConsumedMessage,
  MessageBrokerPort,
  MessageConsumerPort,
  MessageHandler,
} from './message-broker.port';

const decode = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : Buffer.isBuffer(value)
      ? value.toString('utf8')
      : String(value);

const decodeHeaders = (headers: Record<string, unknown> | undefined): Record<string, string> => {
  const decoded: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (value !== undefined) {
      decoded[name] = Array.isArray(value) ? value.map(decode).join(',') : decode(value);
    }
  }
  return decoded;
};

/**
 * Kafka adapter. Connecting is lazy so a service can boot (and report health)
 * while the broker is down; the first publish/subscribe retries by reconnecting.
 */
@Injectable()
export class KafkaMessageBroker extends MessageBrokerPort implements MessageConsumerPort {
  private readonly kafka: Kafka;
  private producerClient?: Producer;
  private readonly consumers: Consumer[] = [];

  constructor(config: ConfigService) {
    super();
    this.kafka = new Kafka({
      clientId: config.get<string>('kafkaClientId') ?? 'paylink',
      brokers: config.get<string[]>('kafkaBrokers') ?? ['localhost:9092'],
    });
  }

  async publish(message: BrokerMessage): Promise<void> {
    this.producerClient ??= this.kafka.producer();
    if (!this.producerClient) {
      return;
    }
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

  async subscribe(topic: string, groupId: string, handler: MessageHandler): Promise<void> {
    const consumer = this.kafka.consumer({ groupId });
    await consumer.connect();
    await consumer.subscribe({ topic, fromBeginning: false });
    await consumer.run({
      eachMessage: async ({ topic: deliveredTopic, message }) => {
        const event: ConsumedMessage = {
          topic: deliveredTopic,
          key: message.key?.toString() ?? '',
          value: message.value ? JSON.parse(message.value.toString('utf8')) : null,
          headers: decodeHeaders(message.headers),
        };
        await handler(event);
      },
    });
    this.consumers.push(consumer);
  }

  async disconnect(): Promise<void> {
    await Promise.all(this.consumers.map((consumer) => consumer.disconnect()));
    await this.producerClient?.disconnect();
  }
}
