import { Injectable } from '@nestjs/common';
import { Money } from '@paylink/platform';
import type { Payment } from '@prisma/client';
import { FeesCommissionsPort } from '../fees-commissions/ports/fees-commissions-port.port';
import { BusinessCalendar } from './business-calendar.service';
import {
  LedgerPort,
  type LedgerStepCommand,
  type LedgerStepResult,
} from './ports/ledger-port.port';
import { SagaRepository } from './repositories/saga.repository';
import { SagaCoordinator, type SagaStepHandler } from './saga-coordinator.service';

export interface HoldOutcome {
  held: boolean;
  reason?: string;
}

class HoldRefusedError extends Error {}
export class SettleRefusedError extends Error {
  constructor(message = 'S2 refused settlement') {
    super(message);
    this.name = 'SettleRefusedError';
  }
}

/**
 * The hold/settle/release sagas shared by payment, refund and unknown
 * resolution. Each step is idempotent by `(sagaId, step)`; an unacknowledged
 * call is always read back before anything is retried, and silence keeps the
 * hold.
 */
@Injectable()
export class PaymentFundsService {
  constructor(
    private readonly sagas: SagaCoordinator,
    private readonly sagaRows: SagaRepository,
    private readonly ledger: LedgerPort,
    private readonly fees: FeesCommissionsPort,
    private readonly calendar: BusinessCalendar,
  ) {}

  async hold(payment: Payment): Promise<HoldOutcome> {
    const saga = await this.sagas.run({
      sagaType: 'payment_hold',
      paymentRef: payment.paymentRef,
      steps: [this.holdStep(payment)],
    });

    if (saga.status === 'COMPLETED') {
      return { held: true };
    }
    if (saga.status === 'UNKNOWN') {
      const acknowledgement = await this.ledger.readStep(saga.sagaId, 'hold_funds');
      if (acknowledgement?.status === 'DONE') {
        await this.sagas.markCompleted('payment_hold', payment.paymentRef);
        return { held: true };
      }
      if (acknowledgement?.status === 'REFUSED') {
        await this.sagas.markCompensated('payment_hold', payment.paymentRef);
        return { held: false, reason: acknowledgement.reason ?? 'INSUFFICIENT_FUNDS' };
      }
      // No ack / unknown: keep saga UNKNOWN and surface outage.
      return { held: false, reason: 'S2_UNAVAILABLE' };
    }
    // Definitive refusal (saga compensated path from execute).
    return {
      held: false,
      reason: saga.status === 'COMPENSATED' ? 'INSUFFICIENT_FUNDS' : 'S2_UNAVAILABLE',
    };
  }

  private holdStep(payment: Payment): SagaStepHandler {
    return {
      step: 'hold_funds',
      compensation: 'release_hold',
      execute: async ({ sagaId, step }) => {
        const result = await this.ledger.holdFunds(
          this.ledgerCommand(sagaId, step, payment, { amountEgp: payment.totalEgp.toFixed(2) }),
        );
        if (result.status === 'DONE') return 'DONE';
        if (result.status === 'UNKNOWN') return 'UNKNOWN';
        throw new HoldRefusedError(result.reason ?? 'INSUFFICIENT_FUNDS');
      },
      compensate: async ({ sagaId }) => {
        // Compensation runs only after a definitive refusal (never on UNKNOWN).
        // Release uses its own step key so S2 idempotency doesn't replay the hold ack.
        await this.ledger.releaseHold(this.ledgerCommand(sagaId, 'release_hold', payment));
      },
    };
  }

  async settle(payment: Payment): Promise<boolean> {
    const saga = await this.sagas.run({
      sagaType: 'payment_settle',
      paymentRef: payment.paymentRef,
      steps: [this.settleStep(payment)],
    });

    if (saga.status === 'COMPLETED') {
      return true;
    }
    if (saga.status === 'UNKNOWN' || saga.status === 'COMPENSATED' || saga.status === 'FAILED') {
      const acknowledgement = await this.ledger.readStep(saga.sagaId, 'settle_funds');
      if (acknowledgement?.status === 'DONE') {
        await this.sagas.markCompleted('payment_settle', payment.paymentRef);
        return true;
      }
      if (acknowledgement?.status === 'REFUSED') {
        throw new Error(acknowledgement.reason ?? 'S2 refused settlement');
      }
      // No ack / unknown: stay for retry.
      return false;
    }
    return false;
  }

  private settleStep(payment: Payment): SagaStepHandler {
    return {
      step: 'settle_funds',
      compensation: 'reverse_settle',
      execute: async ({ sagaId, step }) => {
        const result = await this.ledger.settleHold(
          this.ledgerCommand(sagaId, step, payment, {
            amountEgp: payment.amountEgp.toFixed(2),
            feeEgp: payment.feeEgp.toFixed(2),
            commissionEgp: payment.agentId
              ? (
                  await this.fees.calculateCommission(
                    Money.from(payment.feeEgp.toFixed(2)),
                    payment.agentId,
                  )
                ).amount
              : '0.00',
          }),
        );
        if (result.status === 'DONE') return 'DONE';
        if (result.status === 'UNKNOWN') return 'UNKNOWN';
        throw new Error(result.reason ?? 'S2 refused settlement');
      },
      compensate: async ({ sagaId }) => {
        await this.ledger.reverseSettle(this.ledgerCommand(sagaId, 'reverse_settle', payment));
      },
    };
  }

  async release(payment: Payment): Promise<boolean> {
    const saga = await this.sagas.run({
      sagaType: 'payment_release',
      paymentRef: payment.paymentRef,
      steps: [this.releaseStep(payment)],
    });

    if (saga.status === 'COMPLETED') {
      return true;
    }
    if (saga.status === 'UNKNOWN') {
      const acknowledgement = await this.ledger.readStep(saga.sagaId, 'release_hold');
      if (acknowledgement?.status === 'DONE') {
        await this.sagas.markCompleted('payment_release', payment.paymentRef);
        return true;
      }
    }
    return false;
  }

  private releaseStep(payment: Payment): SagaStepHandler {
    return {
      step: 'release_hold',
      execute: async ({ sagaId, step }) => {
        const result = await this.ledger.releaseHold(this.ledgerCommand(sagaId, step, payment));
        if (result.status === 'DONE') return 'DONE';
        if (result.status === 'UNKNOWN') return 'UNKNOWN';
        throw new Error(result.reason ?? 'S2 refused release');
      },
      compensate: async () => undefined,
    };
  }

  /**
   * Reads one step acknowledgement from the ledger by the payment's saga.
   * `null` means the saga or the step never committed anything.
   */
  async readStep(
    sagaType: string,
    paymentRef: string,
    step: string,
  ): Promise<LedgerStepResult | null> {
    const saga = await this.sagaRows.find(sagaType, paymentRef);
    if (!saga) return null;
    return this.ledger.readStep(saga.sagaId, step);
  }

  private ledgerCommand(
    sagaId: string,
    step: string,
    payment: Payment,
    extra: Partial<LedgerStepCommand> = {},
  ): LedgerStepCommand {
    return {
      sagaId,
      step,
      paymentRef: payment.paymentRef,
      walletId: payment.walletId,
      businessDate: this.calendar.businessDate(new Date()),
      ...extra,
    };
  }
}
