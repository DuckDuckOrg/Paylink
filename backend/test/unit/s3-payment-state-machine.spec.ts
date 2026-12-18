import type { PaymentState } from '@prisma/client';
import type { PaymentEvent } from '../../apps/s3-payment-orchestration/src/payments/domain/payment-event';
import { PaymentStateMachine } from '../../apps/s3-payment-orchestration/src/payments/payment-state-machine.service';
import { MemoryPaymentRepository, dec } from '../doubles/s3-fakes';

const LEGAL: Array<[string, PaymentState, PaymentEvent, PaymentState]> = [
  ['T2', 'INITIATED', 'CHECKS_PASSED', 'FUNDSHELD'],
  ['T3', 'INITIATED', 'CHECKS_FAILED', 'REJECTED'],
  ['T4', 'FUNDSHELD', 'ADAPTER_DISPATCHED', 'SENTTOBILLER'],
  ['T19', 'FUNDSHELD', 'DISPATCH_ABORTED', 'FAILED'],
  ['T5', 'SENTTOBILLER', 'SUCCESS_CONFIRMED', 'COMPLETED'],
  ['T6', 'SENTTOBILLER', 'EXPLICIT_REFUSAL', 'FAILED'],
  ['T7', 'SENTTOBILLER', 'TIMEOUT', 'UNKNOWN'],
  ['T8', 'SENTTOBILLER', 'NETCO_ENQUEUED', 'PENDINGBATCH'],
  ['T9', 'UNKNOWN', 'REQUERY_DUE', 'UNKNOWN'],
  ['T10', 'UNKNOWN', 'RESULT_SUCCESS', 'COMPLETED'],
  ['T11', 'UNKNOWN', 'RESULT_FAILURE', 'FAILED'],
  ['T12', 'PENDINGBATCH', 'RESULT_SUCCESS', 'COMPLETED'],
  ['T13', 'PENDINGBATCH', 'RESULT_FAILURE', 'FAILED'],
  ['T14', 'PENDINGBATCH', 'NO_RESULT_BY_T2', 'UNKNOWN'],
  ['T15', 'COMPLETED', 'REFUND_REQUESTED', 'REFUNDREQUESTED'],
  ['T17', 'REFUNDREQUESTED', 'REFUND_APPROVED', 'REFUNDED'],
  ['T18', 'REFUNDREQUESTED', 'REFUND_REJECTED', 'COMPLETED'],
];

describe('S3-PAY-03 - payment state machine', () => {
  const machine = new PaymentStateMachine();

  it.each(LEGAL)('S3-PAY-03 - allows %s %s -> %s on %s', (_id, from, event, to) => {
    expect(machine.canTransition(from, event)).toBe(true);
    expect(machine.next(from, event)).toBe(to);
  });

  it('S3-PAY-03 - rejects Completed -> FundsHeld', () => {
    expect(machine.canTransition('COMPLETED', 'CHECKS_PASSED')).toBe(false);
    expect(() => machine.next('COMPLETED', 'CHECKS_PASSED')).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'STATE_CONFLICT' }),
      }),
    );
  });

  it('S3-PAY-03 - terminal states never transition', () => {
    const events: PaymentEvent[] = ['CHECKS_PASSED', 'TIMEOUT', 'REFUND_APPROVED'];
    for (const state of ['REJECTED', 'REFUNDED'] as PaymentState[]) {
      for (const event of events) {
        expect(machine.canTransition(state, event)).toBe(false);
      }
    }
  });

  it('S3-PAY-03 - a stale expected version loses and leaves the row untouched', async () => {
    const repository = new MemoryPaymentRepository();
    const payment = await repository.create({
      paymentRef: 'PL-CAS-1',
      customerId: '00000000-0000-4000-8000-000000000001',
      walletId: '00000000-0000-4000-8000-000000000020',
      billerId: '00000000-0000-4000-8000-000000000010',
      serviceId: '00000000-0000-4000-8000-000000000011',
      amountEgp: '100.00',
      feeEgp: '2.50',
      totalEgp: '102.50',
      currency: 'EGP',
      state: 'INITIATED',
      actorType: 'CUSTOMER',
      actorId: '00000000-0000-4000-8000-000000000001',
    });

    const won = await repository.transition(payment.paymentRef, 'INITIATED', 0, {
      state: 'FUNDSHELD',
    });
    expect(won).toMatchObject({ state: 'FUNDSHELD', stateVersion: 1 });

    const lost = await repository.transition(payment.paymentRef, 'INITIATED', 0, {
      state: 'REJECTED',
    });
    expect(lost).toBeNull();
    expect(await repository.findByRef(payment.paymentRef)).toMatchObject({
      state: 'FUNDSHELD',
      stateVersion: 1,
    });
    expect(dec('1.00').toFixed(2)).toBe('1.00');
  });
});
