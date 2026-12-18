import type { Payment } from '@prisma/client';

export type RefundEligibility =
  | { kind: 'ELIGIBLE' }
  | { kind: 'NOTHING_TO_REFUND' }
  | { kind: 'ALREADY_OPEN' }
  | { kind: 'WINDOW_CLOSED' }
  | { kind: 'NOT_SETTLED' }
  | { kind: 'NOT_REFUNDABLE' };

export interface RefundEligibilityInput {
  payment: Pick<Payment, 'state' | 'refundDeadline'>;
  now: Date;
  hasOpenRequest: boolean;
  holdReleasePosted: boolean;
}

/**
 * T15's precondition (FR-27, A5, A11, A12). Only a Completed payment inside the
 * inclusive refund window with no open request is refundable. A Failed payment
 * is already settled by its hold release: the only honest answer is the
 * documented no-op, never a second credit.
 */
export function refundEligibility(input: RefundEligibilityInput): RefundEligibility {
  const { payment } = input;

  if (payment.state === 'FAILED') {
    return input.holdReleasePosted ? { kind: 'NOTHING_TO_REFUND' } : { kind: 'NOT_SETTLED' };
  }
  if (payment.state !== 'COMPLETED') {
    return { kind: 'NOT_REFUNDABLE' };
  }
  if (input.hasOpenRequest) {
    return { kind: 'ALREADY_OPEN' };
  }
  if (!payment.refundDeadline || input.now.getTime() > payment.refundDeadline.getTime()) {
    return { kind: 'WINDOW_CLOSED' };
  }
  return { kind: 'ELIGIBLE' };
}
