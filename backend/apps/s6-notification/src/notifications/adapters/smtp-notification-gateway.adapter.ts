import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import {
  DeliveryReceipt,
  NotificationGatewayPort,
  OutboundNotification,
  OtpDeliveryResult,
  OtpNotification,
} from '../ports/notification-gateway-port.port';

/**
 * SMTP email delivery for OTP and notifications. Requires SMTP_HOST (and usually
 * SMTP_USER / SMTP_PASS). SMS/PUSH channels are emailed to recipientAddress when
 * present; without an address the send fails closed.
 */
@Injectable()
export class SmtpNotificationGateway extends NotificationGatewayPort {
  private readonly logger = new Logger(SmtpNotificationGateway.name);
  private readonly transporter: Transporter | null;
  private readonly from: string;

  constructor() {
    super();
    const host = process.env.SMTP_HOST?.trim();
    this.from = process.env.SMTP_FROM?.trim() || 'Paylink <noreply@paylink.local>';
    if (!host) {
      this.transporter = null;
      return;
    }
    this.transporter = nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth:
        process.env.SMTP_USER && process.env.SMTP_PASS
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
          : undefined,
    });
  }

  async sendOtp(notification: OtpNotification): Promise<OtpDeliveryResult> {
    const to = notification.recipientAddress?.trim();
    if (!to) {
      throw new ServiceUnavailableException('OTP email recipient is missing.');
    }
    const info = await this.dispatch(to, 'PayLink verification code', notification.message);
    return { providerMessageId: info.messageId };
  }

  async send(notification: OutboundNotification): Promise<DeliveryReceipt> {
    const to = notification.recipientRef;
    const info = await this.dispatch(to, 'PayLink notification', notification.message);
    return { providerMessageId: info.messageId };
  }

  private async dispatch(
    to: string,
    subject: string,
    text: string,
  ): Promise<{ messageId?: string }> {
    if (!this.transporter) {
      throw new ServiceUnavailableException('SMTP notification gateway is not configured.');
    }
    const info = await this.transporter.sendMail({
      from: this.from,
      to,
      subject,
      text,
    });
    this.logger.log(`smtp sent to=${to} id=${info.messageId ?? 'unknown'}`);
    return { messageId: typeof info.messageId === 'string' ? info.messageId : undefined };
  }
}
