import { Injectable, Logger } from '@nestjs/common';
import {
  DeliveryReceipt,
  NotificationGatewayPort,
  OutboundNotification,
  OtpDeliveryResult,
  OtpNotification,
} from '../ports/notification-gateway-port.port';

/**
 * Development delivery adapter: prints the rendered message (including OTP) to
 * the service log so local stacks can verify async delivery without SMS/SMTP.
 */
@Injectable()
export class ConsoleNotificationGateway extends NotificationGatewayPort {
  private readonly logger = new Logger(ConsoleNotificationGateway.name);
  private sequence = 0;

  async sendOtp(notification: OtpNotification): Promise<OtpDeliveryResult> {
    this.sequence += 1;
    const to = notification.recipientAddress ?? notification.recipientRef;
    this.logger.log(
      `OTP ${notification.channel} -> ${to} | ${notification.message} | key=${notification.idempotencyKey}`,
    );
    return { providerMessageId: `console-otp-${this.sequence}` };
  }

  async send(notification: OutboundNotification): Promise<DeliveryReceipt> {
    this.sequence += 1;
    this.logger.log(
      `NOTIFY ${notification.channel} -> ${notification.recipientRef} | ${notification.message} | key=${notification.idempotencyKey}`,
    );
    return { providerMessageId: `console-${this.sequence}` };
  }
}
