import { ServiceUnavailableException } from '@nestjs/common';
import type { NotificationChannel } from '@prisma/client';

export interface OtpNotification {
  /** Actor id from S1. A real adapter resolves it to a phone or push token. */
  recipientRef: string;
  /** Email (or other address) when S1 included it on the OTP event. */
  recipientAddress?: string;
  channel: NotificationChannel;
  code: string;
  /** Rendered OTP text, built in memory and never persisted. */
  message: string;
  expiresAt: Date;
  /** Stable across retries so a provider can suppress a duplicate send. */
  idempotencyKey: string;
}

export interface OutboundNotification {
  recipientRef: string;
  channel: NotificationChannel;
  message: string;
  /** Stable across retries so a provider can suppress a duplicate send. */
  idempotencyKey: string;
}

export interface OtpDeliveryResult {
  providerMessageId?: string;
}

export type DeliveryReceipt = OtpDeliveryResult;

/**
 * External delivery boundary. The in-repo adapter is a mock: no SMS or push
 * provider exists in this repository, so production wiring is a config change.
 */
export abstract class NotificationGatewayPort {
  abstract sendOtp(notification: OtpNotification): Promise<OtpDeliveryResult>;
  abstract send(notification: OutboundNotification): Promise<DeliveryReceipt>;
}

export class UnconfiguredNotificationGateway extends NotificationGatewayPort {
  async sendOtp(): Promise<never> {
    throw new ServiceUnavailableException('Notification gateway is not configured.');
  }

  async send(): Promise<never> {
    throw new ServiceUnavailableException('Notification gateway is not configured.');
  }
}
