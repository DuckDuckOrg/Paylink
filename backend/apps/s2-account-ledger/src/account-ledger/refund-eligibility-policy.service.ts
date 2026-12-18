import { Injectable } from '@nestjs/common';

export interface RefundEligibilityInput {
  payment: { state: string; customerId: string; refundDeadline: Date | null };
  requesterId: string;
  hasOpenRequest: boolean;
  now?: Date;
}

export interface RefundEligibilityDecision {
  eligible: boolean;
  code?: string;
  reason?: string;
}

/** Pure refund gate shared by the wallet API and its tests. */
@Injectable()
export class RefundEligibilityPolicy {
  evaluate(input: RefundEligibilityInput): RefundEligibilityDecision {
    const now = input.now ?? new Date();
    if (input.payment.customerId !== input.requesterId) {
      return { eligible: false, code: 'FORBIDDEN', reason: 'Not the payment owner.' };
    }
    if (input.hasOpenRequest) {
      return {
        eligible: false,
        code: 'STATE_CONFLICT',
        reason: 'A refund request is already open.',
      };
    }
    if (input.payment.state === 'FAILED') {
      return {
        eligible: false,
        code: 'NOTHING_TO_REFUND',
        reason: 'Payment failed; nothing to refund.',
      };
    }
    if (input.payment.state !== 'COMPLETED') {
      return {
        eligible: false,
        code: 'STATE_CONFLICT',
        reason: `Payment is ${input.payment.state}.`,
      };
    }
    if (!input.payment.refundDeadline || input.payment.refundDeadline.getTime() < now.getTime()) {
      return {
        eligible: false,
        code: 'REFUND_WINDOW_CLOSED',
        reason: 'The refund window has closed.',
      };
    }
    return { eligible: true };
  }
}
