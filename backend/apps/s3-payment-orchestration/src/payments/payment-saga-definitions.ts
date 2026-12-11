import type { SagaStepDefinition } from './repositories/saga.repository';

/**
 * The four money sagas. A step name is the idempotency key the owning service
 * stores as `(sagaId, step)`, so a retry after a crash returns the same ack
 * instead of moving money twice. A compensation is the named reversal.
 *
 * The sequence diagrams in `docs/design/` are the behavioral source; the
 * docs-consistency test fails if a name here disappears from them.
 */
export const HOLD_SAGA_STEPS: SagaStepDefinition[] = [
  { step: 'hold_funds', compensation: 'release_hold' },
];

export const SETTLE_SAGA_STEPS: SagaStepDefinition[] = [
  { step: 'settle_funds', compensation: 'reverse_settle' },
];

/** A released hold is retried, never compensated: it cannot be safely re-held. */
export const RELEASE_SAGA_STEPS: SagaStepDefinition[] = [{ step: 'release_hold' }];

/** The credit is confirmed only after S2 acks; an unacked credit is retried. */
export const REFUND_SAGA_STEPS: SagaStepDefinition[] = [{ step: 'credit_wallet' }];

export const MONEY_SAGA_STEPS: SagaStepDefinition[] = [
  ...HOLD_SAGA_STEPS,
  ...SETTLE_SAGA_STEPS,
  ...RELEASE_SAGA_STEPS,
  ...REFUND_SAGA_STEPS,
];
