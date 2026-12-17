import { Money } from '@paylink/platform';
import { DiscrepancyClassifier } from '../../apps/s7-reconciliation/src/reconciliation/discrepancy-classifier.service';
import type {
  PaymentSnapshot,
  SettlementLine,
} from '../../apps/s7-reconciliation/src/reconciliation/domain/settlement';

const classifier = new DiscrepancyClassifier();

const local = (overrides: Partial<PaymentSnapshot> = {}): PaymentSnapshot => ({
  paymentRef: 'PL-1',
  state: 'COMPLETED',
  amountEgp: Money.from('10.00'),
  feeEgp: Money.from('0.50'),
  billerReference: 'B-1',
  ...overrides,
});

const settlement = (overrides: Partial<SettlementLine> = {}): SettlementLine => ({
  lineNo: 1,
  paymentRef: 'PL-1',
  amountEgp: Money.from('10.00'),
  status: 'SUCCESS',
  outcome: 'SUCCESS',
  billerReference: 'B-1',
  ...overrides,
});

describe('S7-RECON discrepancy classifier', () => {
  it.each([
    ['a settlement line with no local payment', null, settlement(), 'MISSING'],
    ['a local payment absent from the file', local(), null, 'MISSING'],
    ['nothing on either side', null, null, null],
    ['a matching completed payment', local(), settlement(), null],
    [
      'a completed payment with another amount',
      local(),
      settlement({ amountEgp: Money.from('9.99') }),
      'AMOUNT_MISMATCH',
    ],
    [
      'a completed payment the biller reports failed',
      local(),
      settlement({ outcome: 'FAILED' }),
      'STATUS_MISMATCH',
    ],
    [
      'a stale success after a released Failed payment',
      local({ state: 'FAILED' }),
      settlement(),
      'STALE_SUCCESS',
    ],
    [
      'a stale success after a Rejected payment',
      local({ state: 'REJECTED' }),
      settlement(),
      'STALE_SUCCESS',
    ],
    [
      'a late capture against an Unknown payment',
      local({ state: 'UNKNOWN' }),
      settlement(),
      'LATE_CAPTURE',
    ],
    [
      'a failed payment the biller also reports failed',
      local({ state: 'FAILED' }),
      settlement({ outcome: 'FAILED' }),
      null,
    ],
    [
      'an unknown payment the biller reports failed',
      local({ state: 'UNKNOWN' }),
      settlement({ outcome: 'FAILED' }),
      null,
    ],
  ] as const)('classifies %s as %s', (_label, snapshot, line, expected) => {
    expect(classifier.classify(snapshot, line)).toBe(expected);
    expect(classifier.isDiscrepancy(snapshot, line)).toBe(expected !== null);
  });
});
