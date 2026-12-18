import { Injectable } from '@nestjs/common';

export interface NotificationTemplateInput {
  eventKey: string;
  channel: 'SMS' | 'PUSH';
  paymentRef?: string | null;
}

@Injectable()
export class TemplateRenderer {
  render(input: NotificationTemplateInput): string {
    const ref = input.paymentRef ?? 'your payment';
    const state = input.eventKey.split('.')[2];
    if (state === 'COMPLETED') {
      return `Payment ${ref} completed. Thank you.`;
    }
    if (state === 'FAILED') {
      return `Payment ${ref} failed. Check the app for the reason.`;
    }
    if (state === 'REFUNDED') {
      return `Payment ${ref} was refunded to your wallet.`;
    }
    return `Payment ${ref} update: open the app for details.`;
  }
}
