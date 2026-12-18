import { jest } from '@jest/globals';
import { Money } from '@paylink/platform';
import { ReconciliationEngine } from '../../apps/s7-reconciliation/src/reconciliation/reconciliation-engine.service';
import { DiscrepancyClassifier } from '../../apps/s7-reconciliation/src/reconciliation/discrepancy-classifier.service';
import type {
  PaymentSnapshot,
  SettlementLine,
} from '../../apps/s7-reconciliation/src/reconciliation/domain/settlement';
import {
  FakePaymentReadPort,
  FakeReconciliationDiscrepancyRepository,
  FakeReconciliationRunRepository,
  FakeSettlementLineRepository,
  FakeSettlementRecordRepository,
  makeSettlement,
} from '../harness/s7-fakes';

const BILLER_ID = '11111111-1111-4111-8111-111111111111';
const BUSINESS_DATE = new Date('2026-12-03T00:00:00.000Z');

const line = (overrides: Partial<SettlementLine> = {}): SettlementLine => ({
  lineNo: 1,
  paymentRef: 'PL-1',
  amountEgp: Money.from('10.00'),
  status: 'OK',
  outcome: 'SUCCESS',
  billerReference: null,
  ...overrides,
});

const snapshot = (overrides: Partial<PaymentSnapshot> = {}): PaymentSnapshot => ({
  paymentRef: 'PL-1',
  state: 'COMPLETED',
  amountEgp: Money.from('10.00'),
  feeEgp: Money.from('0.50'),
  billerReference: null,
  ...overrides,
});

function build() {
  const records = new FakeSettlementRecordRepository();
  const lines = new FakeSettlementLineRepository();
  const runs = new FakeReconciliationRunRepository();
  const discrepancies = new FakeReconciliationDiscrepancyRepository();
  const payments = new FakePaymentReadPort();
  const engine = new ReconciliationEngine(
    records,
    lines,
    runs,
    discrepancies,
    payments,
    new DiscrepancyClassifier(),
  );
  const record = makeSettlement({ billerId: BILLER_ID, businessDate: BUSINESS_DATE });
  records.rows.push(record);
  return { records, lines, runs, discrepancies, payments, engine, record };
}

describe('S7 reconciliation engine', () => {
  it('completes a run with no discrepancy for a matching settlement', async () => {
    const h = build();
    await h.lines.saveMany(h.record.settlementRecordId, [line()]);
    h.payments.snapshots = [snapshot()];

    const run = await h.engine.reconcile(BUSINESS_DATE, BILLER_ID);

    expect(run.status).toBe('COMPLETED');
    expect(run.completedAt).toBeInstanceOf(Date);
    expect(h.discrepancies.rows).toHaveLength(0);
    expect(h.runs.audits.map((audit) => audit.action)).toEqual([
      'RECONCILIATION_RUN_STARTED',
      'RECONCILIATION_RUN_COMPLETED',
    ]);
    expect(h.runs.audits.every((audit) => audit.entityId === run.runId)).toBe(true);
  });

  it('flags amount mismatch and both directions of a missing record', async () => {
    const h = build();
    await h.lines.saveMany(h.record.settlementRecordId, [
      line({ lineNo: 1, paymentRef: 'PL-1', amountEgp: Money.from('9.99') }),
      line({ lineNo: 2, paymentRef: 'PL-2', amountEgp: Money.from('5.00') }),
    ]);
    h.payments.snapshots = [snapshot({ paymentRef: 'PL-1' }), snapshot({ paymentRef: 'PL-3' })];

    await h.engine.reconcile(BUSINESS_DATE, BILLER_ID);

    expect(h.discrepancies.rows.map((row) => row.discrepancyType).sort()).toEqual([
      'AMOUNT_MISMATCH',
      'MISSING',
      'MISSING',
    ]);
    expect(h.discrepancies.rows.map((row) => row.paymentRef).sort()).toEqual([
      'PL-1',
      'PL-2',
      'PL-3',
    ]);
    expect(h.discrepancies.rows.every((row) => row.status === 'OPEN')).toBe(true);
  });

  it('Hard Case 7 - flags a settlement success for a payment PayLink recorded as FAILED', async () => {
    const h = build();
    await h.lines.saveMany(h.record.settlementRecordId, [
      line({ paymentRef: 'PL-1', outcome: 'SUCCESS', status: 'PAID' }),
    ]);
    h.payments.snapshots = [snapshot({ paymentRef: 'PL-1', state: 'FAILED' })];

    await h.engine.reconcile(BUSINESS_DATE, BILLER_ID);

    expect(h.discrepancies.rows).toHaveLength(1);
    expect(h.discrepancies.rows[0]).toMatchObject({
      paymentRef: 'PL-1',
      discrepancyType: 'STALE_SUCCESS',
      status: 'OPEN',
    });
  });

  it('is idempotent per settlement record', async () => {
    const h = build();
    await h.lines.saveMany(h.record.settlementRecordId, [line()]);
    h.payments.snapshots = [snapshot()];

    const first = await h.engine.reconcile(BUSINESS_DATE, BILLER_ID);
    const second = await h.engine.reconcile(BUSINESS_DATE, BILLER_ID);

    expect(second.runId).toBe(first.runId);
    expect(h.runs.rows).toHaveLength(1);
    expect(h.runs.audits).toHaveLength(2);
  });

  it('marks the run FAILED when the payment read fails', async () => {
    const h = build();
    await h.lines.saveMany(h.record.settlementRecordId, [line()]);
    jest.spyOn(h.payments, 'findByDate').mockRejectedValueOnce(new Error('projection down'));

    await expect(h.engine.reconcile(BUSINESS_DATE, BILLER_ID)).rejects.toThrow('projection down');
    expect(h.runs.rows[0].status).toBe('FAILED');
    expect(h.runs.audits.map((audit) => audit.action)).toEqual([
      'RECONCILIATION_RUN_STARTED',
      'RECONCILIATION_RUN_FAILED',
    ]);
  });

  it('reads the payment projection over the Cairo business day', async () => {
    const h = build();
    h.payments.snapshots = [];

    await h.engine.reconcile(BUSINESS_DATE, BILLER_ID);

    expect(h.payments.lastQuery).toEqual({
      from: new Date('2026-12-02T22:00:00.000Z'),
      to: new Date('2026-12-03T22:00:00.000Z'),
      billerId: BILLER_ID,
    });
  });
});
