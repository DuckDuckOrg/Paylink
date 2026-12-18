import { ConflictException, Injectable } from '@nestjs/common';
import type { PaymentState } from '@prisma/client';

const ALLOWED_TRANSITIONS: Record<PaymentState, ReadonlySet<PaymentState>> = {
  INITIATED: new Set(['FUNDSHELD', 'REJECTED']),
  FUNDSHELD: new Set(['SENTTOBILLER', 'FAILED']),
  SENTTOBILLER: new Set(['COMPLETED', 'FAILED', 'UNKNOWN', 'PENDINGBATCH']),
  UNKNOWN: new Set(['UNKNOWN', 'COMPLETED', 'FAILED']),
  PENDINGBATCH: new Set(['COMPLETED', 'FAILED', 'UNKNOWN']),
  COMPLETED: new Set(['REFUNDREQUESTED']),
  REFUNDREQUESTED: new Set(['REFUNDED', 'COMPLETED']),
  FAILED: new Set(),
  REJECTED: new Set(),
  REFUNDED: new Set(),
};

@Injectable()
export class PaymentStateMachine {
  canTransition(from: PaymentState | null, to: PaymentState): boolean {
    if (from === null) {
      return to === 'INITIATED';
    }
    return ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
  }

  assertTransition(from: PaymentState | null, to: PaymentState, event: string): void {
    if (!this.canTransition(from, to)) {
      throw new ConflictException({
        code: 'STATE_CONFLICT',
        message: `Illegal payment transition ${from ?? 'NULL'} -> ${to} on ${event}.`,
      });
    }
  }
}
