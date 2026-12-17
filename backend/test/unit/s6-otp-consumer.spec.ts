import { jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import {
  ConsumedMessage,
  MessageConsumerPort,
  MessageHandler,
} from '../../apps/s6-notification/src/messaging/message-broker.port';
import {
  NotificationGatewayPort,
  OtpDeliveryResult,
  OtpNotification,
} from '../../apps/s6-notification/src/notifications/ports/notification-gateway-port.port';
import {
  OtpClaim,
  OtpClaimResult,
  OtpNotificationRepository,
} from '../../apps/s6-notification/src/notifications/otp/otp-notification.repository';
import {
  OTP_CONSUMER,
  OtpNotificationConsumer,
} from '../../apps/s6-notification/src/notifications/otp/otp-notification.consumer';
import { OTP_REQUESTED_EVENT } from '../../apps/s6-notification/src/notifications/otp/otp-event';

class FakeConsumer extends MessageConsumerPort {
  handler?: MessageHandler;
  readonly subscriptions: Array<{ topic: string; groupId: string }> = [];

  async subscribe(topic: string, groupId: string, handler: MessageHandler): Promise<void> {
    this.subscriptions.push({ topic, groupId });
    this.handler = handler;
  }

  deliver(message: ConsumedMessage): Promise<void> {
    return this.handler?.(message) ?? Promise.resolve();
  }

  async disconnect(): Promise<void> {
    this.handler = undefined;
  }
}

class FakeRepository extends OtpNotificationRepository {
  beginResult: OtpClaimResult = {
    state: 'attempt',
    claim: {
      eventId: '',
      consumer: OTP_CONSUMER,
      channel: 'SMS',
      maxAttempts: 4,
      notificationId: randomUUID(),
      attemptNo: 1,
    },
  };
  terminal = true;
  readonly sent: OtpClaim[] = [];
  readonly failed: Array<{ claim: OtpClaim; errorCode: string }> = [];
  readonly skipped: Array<{ eventId: string; reason: string; ownerId?: string }> = [];
  readonly deadLetters: Array<{
    consumer: string;
    topic: string;
    eventId?: string;
    reason: string;
  }> = [];
  readonly begins: string[] = [];
  readonly owners: Array<string | undefined> = [];

  async begin(
    eventId: string,
    _consumer?: string,
    _channel?: string,
    _maxAttempts?: number,
    ownerId?: string,
  ): Promise<OtpClaimResult> {
    this.begins.push(eventId);
    this.owners.push(ownerId);
    if (this.beginResult.state === 'attempt') {
      this.beginResult.claim.eventId = eventId;
    }
    return this.beginResult;
  }

  async markSent(claim: OtpClaim): Promise<void> {
    this.sent.push(claim);
  }

  async markFailed(claim: OtpClaim, errorCode: string): Promise<{ terminal: boolean }> {
    this.failed.push({ claim, errorCode });
    return { terminal: this.terminal };
  }

  async markSkipped(
    eventId: string,
    _consumer: string,
    _channel: string,
    reason: string,
    ownerId?: string,
  ): Promise<void> {
    this.skipped.push({ eventId, reason, ownerId });
  }

  async recordDeadLetter(input: {
    consumer: string;
    topic: string;
    messageKey?: string;
    eventId?: string;
    reason: string;
  }): Promise<void> {
    this.deadLetters.push(input);
  }
}

class FakeGateway extends NotificationGatewayPort {
  readonly sent: OtpNotification[] = [];
  error?: Error;

  async sendOtp(notification: OtpNotification): Promise<OtpDeliveryResult> {
    this.sent.push(notification);
    if (this.error) throw this.error;
    return { providerMessageId: 'provider-1' };
  }
}

const config = {
  get: (key: string) =>
    key === 'kafkaTopics'
      ? { notifications: 'paylink.notifications' }
      : key === 'eventsConsumerEnabled'
        ? true
        : undefined,
} as unknown as ConfigService;

const otpEvent = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  eventId: randomUUID(),
  eventType: OTP_REQUESTED_EVENT,
  correlationId: randomUUID(),
  actorId: randomUUID(),
  challengeId: randomUUID(),
  purpose: 'LOGIN',
  action: null,
  channel: 'SMS',
  otp: '123456',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  ...overrides,
});

const message = (value: unknown): ConsumedMessage => ({
  topic: 'paylink.notifications',
  key: 'k',
  value,
  headers: {
    eventType: OTP_REQUESTED_EVENT,
    eventId: (value as { eventId?: string })?.eventId ?? '',
  },
});

describe('S6 OTP notification consumer', () => {
  let consumer: FakeConsumer;
  let repository: FakeRepository;
  let gateway: FakeGateway;
  let otp: OtpNotificationConsumer;

  beforeEach(async () => {
    consumer = new FakeConsumer();
    repository = new FakeRepository();
    gateway = new FakeGateway();
    otp = new OtpNotificationConsumer(consumer, repository, gateway, config);
    await otp.onApplicationBootstrap();
  });

  it('subscribes to the notifications topic with its own group', () => {
    expect(consumer.subscriptions).toEqual([
      { topic: 'paylink.notifications', groupId: 's6-notification-otp' },
    ]);
  });

  it('delivers a valid OTP event in memory and marks it sent', async () => {
    const event = otpEvent();
    await consumer.deliver(message(event));

    expect(gateway.sent).toHaveLength(1);
    expect(gateway.sent[0]).toMatchObject({
      recipientRef: event.actorId,
      channel: 'SMS',
      code: '123456',
      message: expect.stringContaining('123456'),
      idempotencyKey: `${event.eventId}:SMS`,
    });
    expect(repository.sent).toHaveLength(1);
    expect(repository.owners).toEqual([event.actorId]);
  });

  it('deduplicates a redelivered event by event id', async () => {
    const event = otpEvent();
    await consumer.deliver(message(event));
    repository.beginResult = { state: 'done' };
    await consumer.deliver(message(event));

    expect(gateway.sent).toHaveLength(1);
    expect(repository.begins).toEqual([event.eventId, event.eventId]);
  });

  it('does not send an expired OTP', async () => {
    const event = otpEvent({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    await consumer.deliver(message(event));

    expect(gateway.sent).toEqual([]);
    expect(repository.skipped).toEqual([
      { eventId: event.eventId, reason: 'EXPIRED', ownerId: event.actorId },
    ]);
  });

  it('rejects an unsupported schema version without throwing', async () => {
    await expect(
      consumer.deliver(message(otpEvent({ schemaVersion: 2 }))),
    ).resolves.toBeUndefined();
    expect(gateway.sent).toEqual([]);
    expect(repository.begins).toEqual([]);
  });

  it('rejects a malformed OTP without throwing', async () => {
    const event = otpEvent({ otp: 'secret' });
    await expect(consumer.deliver(message(event))).resolves.toBeUndefined();
    expect(gateway.sent).toEqual([]);
    expect(repository.deadLetters).toEqual([
      expect.objectContaining({ eventId: event.eventId, reason: 'invalid_otp' }),
    ]);
    expect(JSON.stringify(repository.deadLetters)).not.toContain('secret');
  });

  it('throws on a retryable provider failure so Kafka redelivers', async () => {
    gateway.error = new Error('provider timeout');
    repository.terminal = false;
    await expect(consumer.deliver(message(otpEvent()))).rejects.toThrow('provider timeout');

    expect(repository.failed).toHaveLength(1);
    expect(repository.failed[0].errorCode).toBe('PROVIDER_TIMEOUT');
  });

  it('acknowledges after terminal provider failure', async () => {
    gateway.error = new Error('invalid recipient');
    repository.terminal = true;
    await expect(consumer.deliver(message(otpEvent()))).resolves.toBeUndefined();

    expect(repository.failed).toHaveLength(1);
  });

  it('ignores payment-result events', async () => {
    await consumer.deliver({
      topic: 'paylink.payment-results',
      key: 'p',
      value: { eventId: randomUUID(), paymentRef: 'PL-1' },
      headers: { eventType: 'payment.result' },
    });

    expect(repository.begins).toEqual([]);
    expect(gateway.sent).toEqual([]);
  });

  it('never logs OTP values', async () => {
    const lines: string[] = [];
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });

    try {
      await consumer.deliver(message(otpEvent({ otp: '999888' })));
      await consumer.deliver(
        message(otpEvent({ otp: '999888', expiresAt: new Date(0).toISOString() })),
      );
      await consumer.deliver(message(otpEvent({ otp: '999888', schemaVersion: 9 })));
    } finally {
      warn.mockRestore();
      log.mockRestore();
      error.mockRestore();
    }

    expect(lines.join('\n')).not.toContain('999888');
  });
});
