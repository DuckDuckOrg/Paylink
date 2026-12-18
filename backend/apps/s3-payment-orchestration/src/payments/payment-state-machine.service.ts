import { ConflictException, Injectable } from '@nestjs/common';
import type { PaymentState } from '@prisma/client';
import type { PaymentEvent } from './domain/payment-event';

/**
 * The transition table of `docs/design/state.puml`. T1 creates INITIATED
 * directly; every later move is one event. An illegal or concurrent move is a
 * 409, never a silent state write.
 */
const TRANSITIONS: Record<PaymentState, Partial<Record<PaymentEvent, PaymentState>>> = {
  INITIATED: {
    CHECKS_PASSED: 'FUNDSHELD',
    CHECKS_FAILED: 'REJECTED',
  },
  FUNDSHELD: {
    ADAPTER_DISPATCHED: 'SENTTOBILLER',
    DISPATCH_ABORTED: 'FAILED',
  },
  SENTTOBILLER: {
    SUCCESS_CONFIRMED: 'COMPLETED',
    EXPLICIT_REFUSAL: 'FAILED',
    TIMEOUT: 'UNKNOWN',
    NETCO_ENQUEUED: 'PENDINGBATCH',
  },
  UNKNOWN: {
    REQUERY_DUE: 'UNKNOWN',
    RESULT_SUCCESS: 'COMPLETED',
    RESULT_FAILURE: 'FAILED',
  },
  PENDINGBATCH: {
    RESULT_SUCCESS: 'COMPLETED',
    RESULT_FAILURE: 'FAILED',
    NO_RESULT_BY_T2: 'UNKNOWN',
  },
  COMPLETED: {
    REFUND_REQUESTED: 'REFUNDREQUESTED',
  },
  REFUNDREQUESTED: {
    REFUND_APPROVED: 'REFUNDED',
    REFUND_REJECTED: 'COMPLETED',
  },
  FAILED: {},
  REJECTED: {},
  REFUNDED: {},
};

@Injectable()
export class PaymentStateMachine {
  canTransition(from: PaymentState, event: PaymentEvent): boolean {
    return TRANSITIONS[from]?.[event] !== undefined;
  }

  next(from: PaymentState, event: PaymentEvent): PaymentState {
    const to = TRANSITIONS[from]?.[event];
    if (!to) {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: `Illegal payment transition ${from} on ${event}`,
      });
    }
    return to;
  }
}
