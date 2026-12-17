import { Injectable } from '@nestjs/common';
import type { DiscrepancyType } from '@prisma/client';
import type { PaymentSnapshot, SettlementLine } from './domain/settlement';

const CLOSED_WITHOUT_CAPTURE = new Set(['FAILED', 'REJECTED']);

/**
 * Compares one settlement line with S7's payment projection. The classifier is
 * pure: it decides the discrepancy type and never mutates balances. Rules, in
 * order:
 *
 * 1. One side absent -> `MISSING`.
 * 2. Settlement succeeded but the payment is already closed -> `STALE_SUCCESS`
 *    (the released hold must never be settled twice).
 * 3. Settlement succeeded while the payment is `UNKNOWN` -> `LATE_CAPTURE`.
 * 4. Both succeeded but the amounts differ -> `AMOUNT_MISMATCH`.
 * 5. Success disagrees in any other way -> `STATUS_MISMATCH`.
 *
 * A settlement failure against a local non-success is a match, not a
 * discrepancy.
 */
@Injectable()
export class DiscrepancyClassifier {
  isDiscrepancy(local: PaymentSnapshot | null, settlement: SettlementLine | null): boolean {
    return this.classify(local, settlement) !== null;
  }

  classify(
    local: PaymentSnapshot | null,
    settlement: SettlementLine | null,
  ): DiscrepancyType | null {
    if (!local && !settlement) {
      return null;
    }
    if (!local || !settlement) {
      return 'MISSING';
    }

    const settlementSucceeded = settlement.outcome === 'SUCCESS';
    const localSucceeded = local.state === 'COMPLETED';

    if (settlementSucceeded && CLOSED_WITHOUT_CAPTURE.has(local.state)) {
      return 'STALE_SUCCESS';
    }
    if (settlementSucceeded && local.state === 'UNKNOWN') {
      return 'LATE_CAPTURE';
    }
    if (settlementSucceeded && localSucceeded) {
      return settlement.amountEgp.equals(local.amountEgp) ? null : 'AMOUNT_MISMATCH';
    }
    if (settlementSucceeded !== localSucceeded) {
      return 'STATUS_MISMATCH';
    }
    return null;
  }
}
