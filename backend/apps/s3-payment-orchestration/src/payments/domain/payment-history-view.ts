import type { ActorType, PaymentState, PaymentStateHistory } from '@prisma/client';
import type { PaymentEvent } from './payment-event';

/** One history row as the API exposes it; the initial row keeps a null fromState. */
export interface PaymentStateHistoryView {
  historyId: string;
  fromState: PaymentState | null;
  toState: PaymentState;
  transitionEvent: PaymentEvent;
  expectedStateVersion: number;
  actorType: ActorType;
  actorId: string;
  reason: string | null;
  occurredAt: string;
}

export interface PaymentHistoryView {
  paymentRef: string;
  items: PaymentStateHistoryView[];
}

export function toPaymentStateHistoryView(row: PaymentStateHistory): PaymentStateHistoryView {
  return {
    historyId: row.historyId,
    fromState: (row.fromState as PaymentState | null) ?? null,
    toState: row.toState as PaymentState,
    transitionEvent: row.transitionEvent as PaymentEvent,
    expectedStateVersion: row.expectedStateVersion,
    actorType: row.actorType as ActorType,
    actorId: row.actorId,
    reason: row.reason,
    occurredAt: row.occurredAt.toISOString(),
  };
}
