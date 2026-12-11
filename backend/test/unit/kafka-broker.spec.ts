import type { ConfigService } from '@paylink/platform';
import type { Consumer, Kafka, Producer } from 'kafkajs';
import { KafkaMessageBroker } from '../../apps/s6-notification/src/messaging/kafka-message-broker.adapter';

const config = {
  get: () => undefined,
} as unknown as ConfigService;

/** Swap the real client for the fake while running the real adapter methods. */
function brokerWith(kafka: Kafka): KafkaMessageBroker {
  const broker = new KafkaMessageBroker(config);
  (broker as unknown as { kafka: Kafka }).kafka = kafka;
  return broker;
}

interface Sent {
  topic: string;
  messages: Array<{ key?: string; value: string; headers?: Record<string, string> }>;
}

function fakeKafka() {
  const sent: Sent[] = [];
  let eachMessage: ((input: unknown) => Promise<void>) | undefined;
  let consumerDisconnects = 0;
  let producerDisconnects = 0;

  const producer = {
    connect: async () => undefined,
    disconnect: async () => {
      producerDisconnects += 1;
    },
    send: async (payload: Sent) => {
      sent.push(payload);
    },
  } as unknown as Producer;

  const consumer = {
    connect: async () => undefined,
    subscribe: async () => undefined,
    run: async ({ eachMessage: handler }: { eachMessage: (input: unknown) => Promise<void> }) => {
      eachMessage = handler;
    },
    disconnect: async () => {
      consumerDisconnects += 1;
    },
  } as unknown as Consumer;

  const kafka = {
    producer: () => producer,
    consumer: () => consumer,
  } as unknown as Kafka;

  return {
    kafka,
    sent,
    deliver: (input: unknown) => eachMessage!(input),
    disconnects: () => ({ consumerDisconnects, producerDisconnects }),
  };
}

describe('S6-NOTIFY-01 - Kafka adapter', () => {
  it('publishes the aggregate key, JSON value and headers', async () => {
    const fake = fakeKafka();
    const broker = brokerWith(fake.kafka);

    await broker.publish({
      topic: 'paylink.payment-results',
      key: 'payment-1',
      value: { paymentRef: 'PL-1' },
      headers: { eventId: 'event-1' },
    });

    expect(fake.sent).toEqual([
      {
        topic: 'paylink.payment-results',
        messages: [
          {
            key: 'payment-1',
            value: JSON.stringify({ paymentRef: 'PL-1' }),
            headers: { eventId: 'event-1' },
          },
        ],
      },
    ]);
  });

  it('decodes a delivered message into the consumer contract', async () => {
    const fake = fakeKafka();
    const broker = brokerWith(fake.kafka);
    const received: unknown[] = [];

    await broker.subscribe('paylink.payment-results', 's6-notification', async (message) => {
      received.push(message);
    });
    await fake.deliver({
      topic: 'paylink.payment-results',
      message: {
        key: Buffer.from('payment-1'),
        value: Buffer.from(JSON.stringify({ paymentRef: 'PL-1' })),
        headers: { eventId: Buffer.from('event-1') },
      },
    });

    expect(received).toEqual([
      {
        topic: 'paylink.payment-results',
        key: 'payment-1',
        value: { paymentRef: 'PL-1' },
        headers: { eventId: 'event-1' },
      },
    ]);

    await broker.disconnect();
    expect(fake.disconnects()).toEqual({ consumerDisconnects: 1, producerDisconnects: 0 });
  });

  it('decodes array headers, string keys and a null value', async () => {
    const fake = fakeKafka();
    const broker = brokerWith(fake.kafka);
    const received: unknown[] = [];

    await broker.subscribe('paylink.payment-results', 's6-notification', async (message) => {
      received.push(message);
    });
    await fake.deliver({
      topic: 'paylink.payment-results',
      message: {
        key: 'plain-key',
        value: null,
        headers: { eventId: [Buffer.from('e'), Buffer.from('1')] },
      },
    });

    expect(received).toEqual([
      {
        topic: 'paylink.payment-results',
        key: 'plain-key',
        value: null,
        headers: { eventId: 'e,1' },
      },
    ]);
  });

  it('disconnects the producer after publishing', async () => {
    const fake = fakeKafka();
    const broker = brokerWith(fake.kafka);
    await broker.publish({ topic: 't', key: 'k', value: {} });

    await broker.disconnect();
    expect(fake.disconnects()).toEqual({ consumerDisconnects: 0, producerDisconnects: 1 });
  });
});
