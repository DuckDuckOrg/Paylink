import { Injectable } from '@nestjs/common';
import type { Payment } from '@prisma/client';

/** The facts `closed` needs beyond the payment row; both are read, never stored. */
export interface ClosureFacts {
  hasOpenRefundRequest: boolean;
  holdReleasePosted: boolean;
}

/**
 * `Closed` is a derived reporting predicate (requirements glossary, A12), not a
 * stored state: Completed closes after its refund window with no open refund,
 * Failed closes once its hold release commits, and Rejected/Refunded are
 * terminal.
 */
@Injectable()
export class PaymentClosedPolicy {
  isClosed(payment: Payment, now: Date, facts: ClosureFacts): boolean {
    switch (payment.state) {
      case 'COMPLETED':
        return (
          payment.refundDeadline !== null &&
          now.getTime() > payment.refundDeadline.getTime() &&
          !facts.hasOpenRefundRequest
        );
      case 'FAILED':
        return facts.holdReleasePosted;
      case 'REJECTED':
      case 'REFUNDED':
        return true;
      default:
        return false;
    }
  }
}
