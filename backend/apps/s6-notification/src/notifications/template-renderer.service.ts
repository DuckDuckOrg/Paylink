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
      return `Payment ${ref} failed. Open the app for the reason.`;
    }
    if (state === 'UNKNOWN') {
      return `Payment ${ref} was sent to the biller. We are waiting for confirmation; the final result will follow.`;
    }
    if (state === 'PENDINGBATCH') {
      return `Payment ${ref} was submitted to the biller. The final result will follow.`;
    }
    if (state === 'REFUNDED') {
      return `Payment ${ref} was refunded to your wallet.`;
    }
    return `Payment ${ref} update: open the app for details.`;
  }
}
