import { Injectable } from '@nestjs/common';
import type { PaymentState } from '@prisma/client';

const TERMINAL_STATES: ReadonlySet<PaymentState> = new Set([
  'COMPLETED',
  'FAILED',
  'REJECTED',
  'REFUNDED',
]);

/** A payment is closed for refund purposes once its refund window has passed. */
@Injectable()
export class PaymentClosedPolicy {
  isClosed(
    payment: { state: PaymentState; refundDeadline: Date | null },
    now: Date = new Date(),
  ): boolean {
    if (payment.refundDeadline) {
      return payment.refundDeadline.getTime() <= now.getTime();
    }
    return TERMINAL_STATES.has(payment.state);
  }
}
