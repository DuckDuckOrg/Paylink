import { jest } from '@jest/globals';
import type { ConfigService } from '@paylink/platform';
import { ReconciliationSchedulerWorker } from '../../apps/s7-reconciliation/src/reconciliation/workers/reconciliation-scheduler-worker.worker';
import type { ReconciliationEngine } from '../../apps/s7-reconciliation/src/reconciliation/reconciliation-engine.service';
import { FakeSettlementRecordRepository, makeRun, makeSettlement } from '../harness/s7-fakes';

const BILLER_ID = '11111111-1111-4111-8111-111111111111';

function build(options: { enabled?: boolean } = {}) {
  const records = new FakeSettlementRecordRepository();
  const reconcile = jest.fn(async () => makeRun());
  const config = {
    get: (key: string) => (key === 'eventsConsumerEnabled' ? (options.enabled ?? true) : undefined),
  } as unknown as ConfigService;
  const scheduler = new ReconciliationSchedulerWorker(
    records,
    { reconcile } as unknown as ReconciliationEngine,
    config,
  );
  return { records, reconcile, scheduler };
}

describe('S7 reconciliation scheduler', () => {
  it('reconciles the previous Cairo business day', async () => {
    const h = build();
    h.records.rows.push(
      makeSettlement({ billerId: BILLER_ID, businessDate: new Date('2026-12-16T00:00:00.000Z') }),
    );

    const reconciled = await h.scheduler.tick(new Date('2026-12-17T10:00:00.000Z'));

    expect(reconciled).toBe(1);
    expect(h.reconcile).toHaveBeenCalledWith(new Date('2026-12-16T00:00:00.000Z'), BILLER_ID);
  });

  it('uses the Cairo date just after UTC midnight', async () => {
    const h = build();
    h.records.rows.push(
      makeSettlement({ billerId: BILLER_ID, businessDate: new Date('2026-12-16T00:00:00.000Z') }),
    );

    // 23:30Z is already 01:30 on 2026-12-17 in Cairo.
    const reconciled = await h.scheduler.tick(new Date('2026-12-16T23:30:00.000Z'));

    expect(reconciled).toBe(1);
    expect(h.reconcile).toHaveBeenCalledWith(new Date('2026-12-16T00:00:00.000Z'), BILLER_ID);
  });

  it('keeps going when one record fails', async () => {
    const h = build();
    h.records.rows.push(
      makeSettlement({ billerId: BILLER_ID, businessDate: new Date('2026-12-16T00:00:00.000Z') }),
      makeSettlement({ billerId: BILLER_ID, businessDate: new Date('2026-12-16T00:00:00.000Z') }),
    );
    h.reconcile.mockRejectedValueOnce(new Error('one bad file'));

    const reconciled = await h.scheduler.tick(new Date('2026-12-17T10:00:00.000Z'));

    expect(reconciled).toBe(1);
    expect(h.reconcile).toHaveBeenCalledTimes(2);
  });

  it('does nothing when no records are pending', async () => {
    const h = build();
    await expect(h.scheduler.tick(new Date('2026-12-17T10:00:00.000Z'))).resolves.toBe(0);
    expect(h.reconcile).not.toHaveBeenCalled();
  });
});
