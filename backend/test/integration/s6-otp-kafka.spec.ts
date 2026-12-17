import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { Kafka, type Admin } from 'kafkajs';
import { KafkaMessageBroker } from '../../apps/s6-notification/src/messaging/kafka-message-broker.adapter';
import {
  NotificationGatewayPort,
  OtpDeliveryResult,
  OtpNotification,
} from '../../apps/s6-notification/src/notifications/ports/notification-gateway-port.port';
import {
  OtpClaimResult,
  OtpNotificationRepository,
} from '../../apps/s6-notification/src/notifications/otp/otp-notification.repository';
import { OtpNotificationConsumer } from '../../apps/s6-notification/src/notifications/otp/otp-notification.consumer';
import { OTP_REQUESTED_EVENT } from '../../apps/s6-notification/src/notifications/otp/otp-event';

const brokers = (process.env.KAFKA_BROKERS ?? '')
  .split(',')
  .map((broker) => broker.trim())
  .filter(Boolean);
const describeKafka =
  process.env.KAFKA_INTEGRATION === '1' && brokers.length ? describe : describe.skip;

jest.setTimeout(60_000);

class FakeGateway extends NotificationGatewayPort {
  readonly sent: OtpNotification[] = [];

  async sendOtp(notification: OtpNotification): Promise<OtpDeliveryResult> {
    this.sent.push(notification);
    return { providerMessageId: 'kafka-test' };
  }
}

class FakeRepository extends OtpNotificationRepository {
  private readonly claimed = new Set<string>();

  async begin(
    eventId: string,
    _consumer?: string,
    _channel?: string,
    _maxAttempts?: number,
    _ownerId?: string,
  ): Promise<OtpClaimResult> {
    if (this.claimed.has(eventId)) return { state: 'done' };
    this.claimed.add(eventId);
    return {
      state: 'attempt',
      claim: {
        eventId,
        consumer: 's6-notification-otp',
        channel: 'SMS',
        maxAttempts: 4,
        notificationId: randomUUID(),
        attemptNo: 1,
      },
    };
  }

  async markSent(): Promise<void> {}
  async markFailed(): Promise<{ terminal: boolean }> {
    return { terminal: true };
  }
  async markSkipped(): Promise<void> {}
  async recordDeadLetter(): Promise<void> {}
}

const waitFor = async (check: () => boolean, timeoutMs = 20_000): Promise<void> => {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for Kafka delivery');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

describeKafka('S6 OTP consumer over real Kafka', () => {
  const topic = `paylink.test.otp.${randomUUID()}`;
  let admin: Admin;
  let broker: KafkaMessageBroker;
  let consumer: OtpNotificationConsumer;
  const gateway = new FakeGateway();

  const config = {
    get: (key: string) =>
      ({
        kafkaBrokers: brokers,
        kafkaClientId: `s6-otp-test-${randomUUID()}`,
        kafkaTopics: { notifications: topic },
        eventsConsumerEnabled: true,
      })[key],
  } as unknown as ConfigService;

  beforeAll(async () => {
    admin = new Kafka({ clientId: 's6-otp-test-admin', brokers }).admin();
    await admin.connect();
    await admin.createTopics({ topics: [{ topic, numPartitions: 1 }] });

    broker = new KafkaMessageBroker(config);
    consumer = new OtpNotificationConsumer(broker, new FakeRepository(), gateway, config);
    await consumer.onApplicationBootstrap();
  });

  afterAll(async () => {
    await broker.disconnect();
    await admin.deleteTopics({ topics: [topic] }).catch(() => undefined);
    await admin.disconnect();
  });

  it('consumes one OTP event and suppresses a duplicate event id', async () => {
    const eventId = randomUUID();
    const event = {
      schemaVersion: 1,
      eventId,
      eventType: OTP_REQUESTED_EVENT,
      correlationId: randomUUID(),
      actorId: randomUUID(),
      challengeId: randomUUID(),
      purpose: 'LOGIN',
      action: null,
      channel: 'SMS',
      otp: '123456',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };

    await broker.publish({
      topic,
      key: event.challengeId,
      value: event,
      headers: { eventType: OTP_REQUESTED_EVENT, eventId },
    });
    await waitFor(() => gateway.sent.length === 1);

    await broker.publish({
      topic,
      key: event.challengeId,
      value: event,
      headers: { eventType: OTP_REQUESTED_EVENT, eventId },
    });
    await new Promise((resolve) => setTimeout(resolve, 1000));

    expect(gateway.sent).toHaveLength(1);
    expect(gateway.sent[0].idempotencyKey).toBe(`${eventId}:SMS`);
  });
});
