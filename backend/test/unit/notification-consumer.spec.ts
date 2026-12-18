import { randomUUID } from 'node:crypto';
import { ConfigService } from '@paylink/platform';
import {
  ConsumedMessage,
  MessageConsumerPort,
  MessageHandler,
} from '../../apps/s6-notification/src/messaging/message-broker.port';
import { EventDedupeCache } from '../../apps/s6-notification/src/notifications/ports/event-dedupe-cache.port';
import { NotificationEventRepository } from '../../apps/s6-notification/src/notifications/repositories/notification-event.repository';
import { NotificationEventConsumer } from '../../apps/s6-notification/src/notifications/workers/notification-event-consumer.worker';

class FakeConsumer extends MessageConsumerPort {
  readonly subscriptions: Array<{ topic: string; groupId: string }> = [];
  handler?: MessageHandler;

  async subscribe(topic: string, groupId: string, handler: MessageHandler): Promise<void> {
    this.subscriptions.push({ topic, groupId });
    this.handler = handler;
  }

  async disconnect(): Promise<void> {
    this.handler = undefined;
  }
}

class FakeEventRepository extends NotificationEventRepository {
  readonly tasks: Array<Parameters<NotificationEventRepository['handleOnce']>[2]> = [];
  readonly processed = new Set<string>();
  calls = 0;
  failNext = false;

  async handleOnce(
    eventId: string,
    consumer: string,
    task: Parameters<NotificationEventRepository['handleOnce']>[2],
  ): Promise<boolean> {
    this.calls += 1;
    if (this.failNext) {
      this.failNext = false;
      throw new Error('database unavailable');
    }
    const key = `${eventId}:${consumer}`;
    if (this.processed.has(key)) {
      return false;
    }
    this.processed.add(key);
    this.tasks.push(task);
    return true;
  }
}

class FakeDedupeCache extends EventDedupeCache {
  readonly seenIds = new Set<string>();

  async seen(eventId: string): Promise<boolean> {
    return this.seenIds.has(eventId);
  }

  async remember(eventId: string): Promise<void> {
    this.seenIds.add(eventId);
  }
}

const config = {
  get: (key: string) => {
    if (key === 'kafkaTopics') {
      return { paymentResults: 'paylink.payment-results' };
    }
    if (key === 'eventsConsumerEnabled') {
      return true;
    }
    return undefined;
  },
} as unknown as ConfigService;

const message = (
  eventId?: string,
  value: Record<string, unknown> = {
    paymentRef: 'PL-1',
    state: 'COMPLETED',
    customerId: randomUUID(),
  },
  eventType = 'payment.completed',
): ConsumedMessage => ({
  topic: 'paylink.payment-results',
  key: 'payment-1',
  value,
  headers: eventId ? { eventId, eventType } : {},
});

function build() {
  const consumer = new FakeConsumer();
  const events = new FakeEventRepository();
  const cache = new FakeDedupeCache();
  const worker = new NotificationEventConsumer(consumer, events, cache, config);
  return { consumer, events, cache, worker };
}

describe('S6-NOTIFY-01 - payment result consumer', () => {
  it('subscribes to the payment result topic and creates SMS + PUSH tasks', async () => {
    const { consumer, events, worker } = build();
    const customerId = randomUUID();

    await worker.onApplicationBootstrap();
    expect(consumer.subscriptions).toEqual([
      { topic: 'paylink.payment-results', groupId: 's6-notification' },
    ]);

    await worker.handle(message('event-1', { paymentRef: 'PL-1', state: 'COMPLETED', customerId }));
    expect(events.tasks).toHaveLength(2);
    expect(events.tasks).toEqual([
      expect.objectContaining({
        paymentRef: 'PL-1',
        ownerId: customerId,
        eventKey: 'payment.result.COMPLETED',
        dedupKey: 'event-1:SMS',
        channel: 'SMS',
        status: 'PENDING',
      }),
      expect.objectContaining({
        paymentRef: 'PL-1',
        ownerId: customerId,
        eventKey: 'payment.result.COMPLETED',
        dedupKey: 'event-1:PUSH',
        channel: 'PUSH',
        status: 'PENDING',
      }),
    ]);
  });

  it('keeps the owner null when the payload has none', async () => {
    const { events, worker } = build();

    await worker.handle(
      message('event-1', { paymentRef: 'PL-1', state: 'FAILED' }, 'payment.failed'),
    );

    expect(events.tasks).toHaveLength(2);
    expect(events.tasks[0]!.ownerId).toBeNull();
  });

  it('sends an awaiting-confirmation event and then the final result', async () => {
    const { events, worker } = build();
    const customerId = randomUUID();

    await worker.handle(
      message('unknown-1', { paymentRef: 'PL-2', state: 'UNKNOWN', customerId }, 'payment.unknown'),
    );
    await worker.handle(
      message(
        'resolved-1',
        { paymentRef: 'PL-2', state: 'COMPLETED', customerId },
        'payment.resolved',
      ),
    );

    expect(events.tasks.map((task) => task.eventKey)).toEqual([
      'payment.result.UNKNOWN',
      'payment.result.UNKNOWN',
      'payment.result.COMPLETED',
      'payment.result.COMPLETED',
    ]);
  });

  it('ignores a non-result event on the topic', async () => {
    const { events, worker } = build();

    await worker.handle(
      message('event-1', { paymentRef: 'PL-1', state: 'FUNDSHELD' }, 'payment.funds_held'),
    );

    expect(events.calls).toBe(0);
    expect(events.tasks).toHaveLength(0);
  });

  it('does not create a second task for a redelivered event', async () => {
    const { events, worker } = build();

    await worker.handle(message('event-1'));
    await worker.handle(message('event-1'));

    expect(events.tasks).toHaveLength(2);
    expect(events.calls).toBe(2);
  });

  it('skips the database when the cache already saw the event', async () => {
    const { cache, events, worker } = build();
    await cache.remember('event-1');

    await worker.handle(message('event-1'));

    expect(events.calls).toBe(0);
    expect(events.tasks).toHaveLength(0);
  });

  it('ignores a message without an eventId header', async () => {
    const { cache, events, worker } = build();

    await worker.handle(message());

    expect(events.calls).toBe(0);
    expect(cache.seenIds.size).toBe(0);
  });

  it('does not lose the event when the transaction fails, and retries it once', async () => {
    const { cache, events, worker } = build();
    events.failNext = true;

    await expect(worker.handle(message('event-1'))).rejects.toThrow('database unavailable');
    expect(cache.seenIds.has('event-1')).toBe(false);

    await worker.handle(message('event-1'));
    expect(events.tasks).toHaveLength(2);
  });

  it('does not subscribe when the consumer is disabled', async () => {
    const consumer = new FakeConsumer();
    const disabled = {
      get: (key: string) =>
        key === 'eventsConsumerEnabled' ? false : key === 'kafkaTopics' ? {} : undefined,
    } as unknown as ConfigService;
    const worker = new NotificationEventConsumer(
      consumer,
      new FakeEventRepository(),
      new FakeDedupeCache(),
      disabled,
    );

    await worker.onApplicationBootstrap();

    expect(consumer.subscriptions).toEqual([]);
  });
});
