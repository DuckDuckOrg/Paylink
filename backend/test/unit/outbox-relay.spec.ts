import { jest } from '@jest/globals';
import type { OutboxEvent } from '@prisma/client';
import type { ConfigService } from '@nestjs/config';
import { OutboxBackoffPolicy } from '../../apps/s6-notification/src/outbox/outbox-backoff-policy.service';
import { OutboxEventFactory } from '../../apps/s6-notification/src/outbox/outbox-event-factory.service';
import { OutboxPoller } from '../../apps/s6-notification/src/outbox/outbox-poller.service';
import { OutboxService } from '../../apps/s6-notification/src/outbox/outbox-service.service';
import { OutboxEventRepository } from '../../apps/s6-notification/src/outbox/repositories/outbox-event.repository';
import { OutboxRelayWorker } from '../../apps/s6-notification/src/outbox/workers/outbox-relay-worker.worker';
import { InMemoryMessageBroker } from '../../apps/s6-notification/src/messaging/in-memory-message-broker.adapter';

class FakeOutboxRepository extends OutboxEventRepository {
  rows: OutboxEvent[] = [];

  async findById(id: string): Promise<OutboxEvent | null> {
    return this.rows.find((row) => row.eventId === id) ?? null;
  }

  async findMany(): Promise<OutboxEvent[]> {
    return this.rows;
  }

  async create(data: Parameters<OutboxEventRepository['create']>[0]): Promise<OutboxEvent> {
    const row = {
      ...data,
      sequenceNo: BigInt(this.rows.length + 1),
      publishedAt: null,
    } as unknown as OutboxEvent;
    this.rows.push(row);
    return row;
  }

  async append(data: Parameters<OutboxEventRepository['append']>[0]): Promise<OutboxEvent> {
    return this.create(data);
  }

  async markFailed(eventId: string, attempts: number): Promise<void> {
    const row = this.rows.find((item) => item.eventId === eventId);
    if (row) Object.assign(row, { attempts, status: 'FAILED' });
  }

  async findPending(limit: number): Promise<OutboxEvent[]> {
    return this.rows.filter((row) => row.status === 'PENDING').slice(0, limit);
  }

  async markPublished(eventId: string, publishedAt: Date): Promise<void> {
    const row = this.rows.find((item) => item.eventId === eventId);
    if (row) Object.assign(row, { status: 'PUBLISHED', publishedAt });
  }

  async markAttempt(
    eventId: string,
    attempts: number,
    status: 'PENDING' | 'FAILED',
  ): Promise<void> {
    const row = this.rows.find((item) => item.eventId === eventId);
    if (row) Object.assign(row, { attempts, status });
  }
}

const config = {
  get: () => ({ notifications: 'paylink.notifications' }),
} as unknown as ConfigService;

function build() {
  const repository = new FakeOutboxRepository();
  const broker = new InMemoryMessageBroker();
  const outbox = new OutboxService(repository, new OutboxEventFactory());
  const relay = new OutboxRelayWorker(new OutboxPoller(repository), broker, outbox, config);
  return { repository, broker, outbox, relay };
}

const append = (outbox: OutboxService, id: string) =>
  outbox.append({
    eventType: 'payment.settled',
    aggregateType: 'Payment',
    aggregateId: id,
    payload: { id },
  });

describe('outbox relay', () => {
  it('publishes pending events in sequence order and marks them published', async () => {
    const { repository, broker, outbox, relay } = build();
    await append(outbox, 'pay-1');
    await append(outbox, 'pay-2');

    await expect(relay.relayOnce()).resolves.toBe(2);

    expect(broker.published.map((message) => message.key)).toEqual(['pay-1', 'pay-2']);
    expect(broker.published[0].topic).toBe('paylink.notifications');
    expect(broker.published[0].headers?.eventId).toBe(repository.rows[0].eventId);
    expect(repository.rows.every((row) => row.status === 'PUBLISHED')).toBe(true);
  });

  it('keeps the event pending and counts the attempt when publishing fails', async () => {
    const { repository, broker, outbox, relay } = build();
    await append(outbox, 'pay-1');
    broker.failNext = new Error('broker unavailable');

    await expect(relay.relayOnce()).resolves.toBe(0);

    expect(repository.rows[0].status).toBe('PENDING');
    expect(repository.rows[0].attempts).toBe(1);
  });

  it('marks the event FAILED once attempts reach the limit', async () => {
    const { repository, broker, outbox, relay } = build();
    await append(outbox, 'pay-1');
    Object.assign(repository.rows[0], { attempts: 4 });
    broker.failNext = new Error('broker unavailable');

    await relay.relayOnce();

    expect(repository.rows[0].status).toBe('FAILED');
    expect(repository.rows[0].attempts).toBe(5);
  });

  it('backs off exponentially with a cap', () => {
    const policy = new OutboxBackoffPolicy();
    expect(policy.delayMs(1)).toBe(1000);
    expect(policy.delayMs(3)).toBe(4000);
    expect(policy.delayMs(20)).toBe(60_000);
  });

  it('counts the attempt when the acknowledgement fails after a publish', async () => {
    const { repository, outbox, relay } = build();
    await append(outbox, 'pay-1');
    jest.spyOn(outbox, 'markPublished').mockRejectedValueOnce(new Error('db unavailable'));

    await expect(relay.relayOnce()).resolves.toBe(0);

    expect(repository.rows[0].status).toBe('PENDING');
    expect(repository.rows[0].attempts).toBe(1);
  });

  it('relays on an interval when enabled and stops on destroy', async () => {
    jest.useFakeTimers();
    try {
      const { relay } = build();
      const run = jest.spyOn(relay, 'relayOnce').mockResolvedValue(0);

      relay.onApplicationBootstrap();
      await jest.advanceTimersByTimeAsync(1000);
      expect(run).toHaveBeenCalledTimes(1);

      relay.onModuleDestroy();
      await jest.advanceTimersByTimeAsync(3000);
      expect(run).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not start the interval when the relay is disabled', () => {
    jest.useFakeTimers();
    try {
      const repository = new FakeOutboxRepository();
      const broker = new InMemoryMessageBroker();
      const outbox = new OutboxService(repository, new OutboxEventFactory());
      const disabled = {
        get: (key: string) => (key === 'outboxRelayEnabled' ? false : undefined),
      } as unknown as ConfigService;
      const relay = new OutboxRelayWorker(new OutboxPoller(repository), broker, outbox, disabled);
      const run = jest.spyOn(relay, 'relayOnce').mockResolvedValue(0);

      relay.onApplicationBootstrap();
      jest.advanceTimersByTime(1000);

      expect(run).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});

void jest;
