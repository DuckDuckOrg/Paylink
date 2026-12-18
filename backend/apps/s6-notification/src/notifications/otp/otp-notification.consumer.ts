import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { ConsumedMessage, MessageConsumerPort } from '../../messaging/message-broker.port';
import { NotificationGatewayPort } from '../ports/notification-gateway-port.port';
import { OtpNotificationRepository } from './otp-notification.repository';
import { OTP_REQUESTED_EVENT, parseOtpRequestedEvent, renderOtpMessage } from './otp-event';

export const OTP_CONSUMER = 's6-notification-otp';
export const OTP_MAX_ATTEMPTS = 4;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const errorCode = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  return /timeout|timed out|aborted/i.test(message) ? 'PROVIDER_TIMEOUT' : 'PROVIDER_ERROR';
};

/**
 * Dedicated consumer for `auth.otp.requested` on the notifications topic.
 * It shares no handler or group with the payment-result consumer.
 *
 * The OTP stays in memory: it is parsed, rendered and handed to the gateway.
 * Only event metadata and delivery outcomes are persisted.
 */
@Injectable()
export class OtpNotificationConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(OtpNotificationConsumer.name);
  private readonly topic: string;
  private readonly enabled: boolean;

  constructor(
    private readonly consumer: MessageConsumerPort,
    private readonly repository: OtpNotificationRepository,
    private readonly gateway: NotificationGatewayPort,
    config: ConfigService,
  ) {
    this.topic =
      config.get<Record<string, string>>('kafkaTopics')?.notifications ?? 'paylink.notifications';
    this.enabled = config.get<boolean>('eventsConsumerEnabled') ?? true;
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.enabled) return;
    await this.consumer.subscribe(this.topic, OTP_CONSUMER, (message) => this.handle(message));
    this.logger.log(`consuming ${this.topic} as ${OTP_CONSUMER}`);
  }

  async handle(message: ConsumedMessage): Promise<void> {
    const rawType =
      message.headers.eventType ??
      (typeof message.value === 'object' && message.value !== null
        ? (message.value as Record<string, unknown>).eventType
        : undefined);
    if (rawType !== OTP_REQUESTED_EVENT) {
      // Other notification events belong to their own consumers.
      return;
    }

    const parsed = parseOtpRequestedEvent(message.value);
    if ('reason' in parsed) {
      const raw = message.value as Record<string, unknown> | null;
      const eventId =
        typeof raw?.eventId === 'string' && UUID.test(raw.eventId) ? raw.eventId : undefined;
      await this.repository.recordDeadLetter({
        consumer: OTP_CONSUMER,
        topic: message.topic,
        messageKey: message.key || undefined,
        eventId,
        reason: parsed.reason,
      });
      // The payload may contain an OTP: log only the reason, never the value.
      this.logger.warn(`s6.otp.rejected reason=${parsed.reason}`);
      return;
    }
    const event = parsed.event;

    const expiresAt = new Date(event.expiresAt);
    if (expiresAt.getTime() <= Date.now()) {
      await this.repository.markSkipped(
        event.eventId,
        OTP_CONSUMER,
        event.channel,
        'EXPIRED',
        event.actorId,
      );
      this.logger.warn(`s6.otp.expired eventId=${event.eventId}`);
      return;
    }

    const claimResult = await this.repository.begin(
      event.eventId,
      OTP_CONSUMER,
      event.channel,
      OTP_MAX_ATTEMPTS,
      event.actorId,
    );
    if (claimResult.state !== 'attempt') {
      return;
    }

    const claim = claimResult.claim;
    try {
      const result = await this.gateway.sendOtp({
        recipientRef: event.actorId,
        recipientAddress: event.recipientAddress,
        channel: event.channel,
        code: event.otp,
        message: renderOtpMessage(event.otp, expiresAt),
        expiresAt,
        idempotencyKey: `${event.eventId}:${event.channel}`,
      });
      await this.repository.markSent(claim, result.providerMessageId);
    } catch (error) {
      const outcome = await this.repository.markFailed(claim, errorCode(error));
      if (!outcome.terminal) {
        // Kafka redelivery drives retries; the attempt counter is durable.
        throw error;
      }
      this.logger.warn(`s6.otp.undelivered eventId=${event.eventId} attempts=${claim.attemptNo}`);
    }
  }
}
