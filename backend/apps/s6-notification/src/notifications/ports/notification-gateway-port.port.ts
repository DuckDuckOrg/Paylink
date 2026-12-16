import { ServiceUnavailableException } from '@nestjs/common';
import type { NotificationChannel } from '@prisma/client';

export interface OtpNotification {
  /** Actor id from S1. A real adapter resolves it to a phone or push token. */
  recipientRef: string;
  channel: NotificationChannel;
  code: string;
  /** Rendered OTP text, built in memory and never persisted. */
  message: string;
  expiresAt: Date;
  /** Stable across retries so a provider can suppress a duplicate send. */
  idempotencyKey: string;
}

export interface OtpDeliveryResult {
  providerMessageId?: string;
}

/**
 * External delivery boundary. The in-repo adapter is unconfigured: no SMS or
 * push provider exists in this repository, so it fails closed instead of
 * pretending a message was sent.
 */
export abstract class NotificationGatewayPort {
  abstract sendOtp(notification: OtpNotification): Promise<OtpDeliveryResult>;
}

export class UnconfiguredNotificationGateway extends NotificationGatewayPort {
  async sendOtp(): Promise<never> {
    throw new ServiceUnavailableException('Notification gateway is not configured.');
  }
}
