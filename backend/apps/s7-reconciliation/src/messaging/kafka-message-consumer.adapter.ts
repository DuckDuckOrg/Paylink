import { Injectable } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { Consumer, Kafka } from 'kafkajs';
import { ConsumedMessage, MessageConsumerPort, MessageHandler } from './message-broker.port';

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
 * Kafka consumer. Connecting is lazy so S7 boots and reports health while the
 * broker is down; the consumer group replays from where it left off.
 */
@Injectable()
export class KafkaMessageConsumer extends MessageConsumerPort {
  private readonly kafka: Kafka;
  private readonly consumers: Consumer[] = [];

  constructor(config: ConfigService) {
    super();
    this.kafka = new Kafka({
      clientId: config.get<string>('kafkaClientId') ?? 'paylink',
      brokers: config.get<string[]>('kafkaBrokers') ?? ['localhost:9092'],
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
  }
}
