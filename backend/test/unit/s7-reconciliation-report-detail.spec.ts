import { NotFoundException } from '@nestjs/common';
import { ReconciliationService } from '../../apps/s7-reconciliation/src/reconciliation/reconciliation.service';
import { ReportGenerator } from '../../apps/s7-reconciliation/src/reconciliation/report-generator.service';
import {
  FakeReconciliationDiscrepancyRepository,
  FakeReconciliationRunRepository,
  makeDiscrepancy,
  makeRun,
  makeSettlement,
  testDecimal,
} from '../harness/s7-fakes';

function build() {
  const runs = new FakeReconciliationRunRepository();
  const discrepancies = new FakeReconciliationDiscrepancyRepository();
  const service = new ReconciliationService(
    runs,
    discrepancies,
    new ReportGenerator(runs, discrepancies),
  );
  return { runs, discrepancies, service };
}

describe('S7-RECON-02 - reconciliation report detail', () => {
  it('returns run metadata, the settlement summary and every discrepancy', async () => {
    const h = build();
    const run = h.runs.seed(
      makeRun({ runNo: 7 }),
      makeSettlement({ fileName: 'netco.csv', totalEgp: testDecimal('250.00') }),
    );
    const open = makeDiscrepancy({
      runId: run.runId,
      detectedAt: new Date('2026-12-04T02:00:00.000Z'),
      status: 'OPEN',
    });
    const resolved = makeDiscrepancy({
      runId: run.runId,
      detectedAt: new Date('2026-12-04T03:00:00.000Z'),
      status: 'RESOLVED',
      resolvedByStaffId: '33333333-3333-4333-8333-333333333333',
      resolutionNotes: 'Biller confirmed the payment.',
    });
    h.discrepancies.seed(resolved, open);

    const report = await h.service.getReconciliationReport(run.runId);

    expect(report).toMatchObject({
      runId: run.runId,
      runNo: 7,
      billerId: run.billerId,
      businessDate: '2026-12-03',
      status: 'COMPLETED',
      settlementTotalEgp: '250.00',
      discrepancyCount: 2,
      generatedAt: '2026-12-04T02:10:00.000Z',
      settlementRecord: {
        fileName: 'netco.csv',
        totalEgp: '250.00',
        importedAt: '2026-12-04T01:00:00.000Z',
        status: 'PROCESSED',
      },
    });
    expect(report.discrepancies.map((item) => item.discrepancyId)).toEqual([
      open.discrepancyId,
      resolved.discrepancyId,
    ]);
    expect(report.discrepancies[1]).toMatchObject({
      status: 'RESOLVED',
      resolutionNotes: 'Biller confirmed the payment.',
    });
    expect(report).not.toHaveProperty('startedByStaffId');
  });

  it('keeps a null payment reference nullable', async () => {
    const h = build();
    const run = h.runs.seed(makeRun());
    h.discrepancies.seed(makeDiscrepancy({ runId: run.runId, paymentRef: null }));

    const report = await h.service.getReconciliationReport(run.runId);

    expect(report.discrepancies[0].paymentRef).toBeNull();
  });

  it('returns 404 when the run does not exist', async () => {
    const h = build();
    await expect(
      h.service.getReconciliationReport('44444444-4444-4444-8444-444444444444'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
