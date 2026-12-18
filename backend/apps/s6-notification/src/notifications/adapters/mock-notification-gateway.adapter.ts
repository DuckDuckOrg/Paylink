import { Injectable, Logger } from '@nestjs/common';
import type { NotificationChannel } from '@prisma/client';
import {
  DeliveryReceipt,
  NotificationGatewayPort,
  OutboundNotification,
  OtpDeliveryResult,
  OtpNotification,
} from '../ports/notification-gateway-port.port';

interface SentRecord {
  channel: NotificationChannel;
  message: string;
  idempotencyKey: string;
}

/**
 * In-repo simulated SMS/push provider. Records what was sent and can be told to
 * fail the next N attempts, which is how outage behaviour is tested.
 */
@Injectable()
export class MockNotificationGateway extends NotificationGatewayPort {
  private readonly logger = new Logger(MockNotificationGateway.name);
  readonly sent: SentRecord[] = [];
  failuresRemaining = 0;

  async sendOtp(notification: OtpNotification): Promise<OtpDeliveryResult> {
    this.maybeFail();
    this.sent.push({
      channel: notification.channel,
      message: notification.message,
      idempotencyKey: notification.idempotencyKey,
    });
    this.logger.log(`otp ${notification.channel} queued for ${notification.recipientRef}`);
    return { providerMessageId: `mock-otp-${this.sent.length}` };
  }

  async send(notification: OutboundNotification): Promise<DeliveryReceipt> {
    this.maybeFail();
    this.sent.push({
      channel: notification.channel,
      message: notification.message,
      idempotencyKey: notification.idempotencyKey,
    });
    this.logger.log(`notification ${notification.channel} queued for ${notification.recipientRef}`);
    return { providerMessageId: `mock-${this.sent.length}` };
  }

  private maybeFail(): void {
    if (this.failuresRemaining > 0) {
      this.failuresRemaining -= 1;
      throw new Error('Simulated SMS/push provider outage.');
    }
  }
}
