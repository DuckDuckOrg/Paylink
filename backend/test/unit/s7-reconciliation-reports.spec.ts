import { BadRequestException } from '@nestjs/common';
import { ReconciliationService } from '../../apps/s7-reconciliation/src/reconciliation/reconciliation.service';
import { ReportGenerator } from '../../apps/s7-reconciliation/src/reconciliation/report-generator.service';
import type { ReconciliationReportsQueryDto } from '../../apps/s7-reconciliation/src/reconciliation/dto/reconciliation.dto';
import {
  FakeReconciliationDiscrepancyRepository,
  FakeReconciliationRunRepository,
  makeRun,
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

const query = (
  overrides: Partial<ReconciliationReportsQueryDto> = {},
): ReconciliationReportsQueryDto => ({ limit: 25, ...overrides }) as ReconciliationReportsQueryDto;

describe('S7-RECON-01 - list reconciliation reports', () => {
  it('lists without filters and maps the API view', async () => {
    const h = build();
    const run = h.runs.seed(makeRun({ runNo: 14 }));
    h.runs.discrepancyCounts.set(run.runId, 2);

    const page = await h.service.listReconciliationReports(query());

    expect(page.total).toBe(1);
    expect(page.nextCursor).toBeNull();
    expect(page.items[0]).toEqual({
      runId: run.runId,
      runNo: 14,
      billerId: run.billerId,
      businessDate: '2026-12-03',
      status: 'COMPLETED',
      settlementTotalEgp: '184230.50',
      discrepancyCount: 2,
      generatedAt: '2026-12-04T02:10:00.000Z',
      completedAt: '2026-12-04T02:10:00.000Z',
    });
    expect(page.items[0]).not.toHaveProperty('settlementRecordId');
    expect(page.items[0]).not.toHaveProperty('startedAt');
  });

  it('applies businessDate, billerId and status filters', async () => {
    const h = build();
    const wanted = h.runs.seed(
      makeRun({
        businessDate: new Date('2026-12-03T00:00:00.000Z'),
        status: 'COMPLETED',
      }),
    );
    h.runs.seed(
      makeRun({
        businessDate: new Date('2026-12-04T00:00:00.000Z'),
        status: 'FAILED',
      }),
    );

    const byDate = await h.service.listReconciliationReports(query({ businessDate: '2026-12-03' }));
    expect(byDate.items.map((item) => item.runId)).toEqual([wanted.runId]);

    const byBiller = await h.service.listReconciliationReports(
      query({ billerId: wanted.billerId }),
    );
    expect(byBiller.items.map((item) => item.runId)).toEqual([wanted.runId]);

    const byStatus = await h.service.listReconciliationReports(query({ status: 'FAILED' }));
    expect(byStatus.total).toBe(1);
    expect(byStatus.items[0].status).toBe('FAILED');
  });

  it('combines filters on data and count queries', async () => {
    const h = build();
    const wanted = h.runs.seed(
      makeRun({
        businessDate: new Date('2026-12-03T00:00:00.000Z'),
        status: 'COMPLETED',
      }),
    );
    h.runs.seed(makeRun({ status: 'FAILED' }));

    const page = await h.service.listReconciliationReports(
      query({
        businessDate: '2026-12-03',
        billerId: wanted.billerId,
        status: 'COMPLETED',
      }),
    );

    expect(page.total).toBe(1);
    expect(page.items.map((item) => item.runId)).toEqual([wanted.runId]);
    expect(h.runs.lastCount).toMatchObject({
      billerId: wanted.billerId,
      status: 'COMPLETED',
    });
  });

  it('returns an empty page and zero total', async () => {
    const h = build();
    await expect(h.service.listReconciliationReports(query())).resolves.toEqual({
      items: [],
      nextCursor: null,
      total: 0,
    });
  });

  it('pages with a keyset cursor and keeps the full total', async () => {
    const h = build();
    const base = new Date('2026-12-04T02:00:00.000Z');
    for (let index = 0; index < 3; index += 1) {
      h.runs.seed(makeRun({ startedAt: new Date(base.getTime() + index * 60_000) }));
    }

    const first = await h.service.listReconciliationReports(query({ limit: 2 }));
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toEqual(expect.any(String));
    expect(first.total).toBe(3);

    const second = await h.service.listReconciliationReports(
      query({ limit: 2, cursor: first.nextCursor ?? undefined }),
    );
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect(second.total).toBe(3);
    expect(second.items[0].runId).not.toBe(first.items[0].runId);
    expect(second.items[0].runId).not.toBe(first.items[1].runId);
  });

  it('orders deterministically by startedAt then runId desc', async () => {
    const h = build();
    const startedAt = new Date('2026-12-04T02:00:00.000Z');
    const low = h.runs.seed(makeRun({ startedAt, runId: '11111111-1111-4111-8111-111111111111' }));
    const high = h.runs.seed(makeRun({ startedAt, runId: '22222222-2222-4222-8222-222222222222' }));

    const page = await h.service.listReconciliationReports(query());
    expect(page.items.map((item) => item.runId)).toEqual([high.runId, low.runId]);
  });

  it('rejects an invalid cursor with 400', async () => {
    const h = build();
    await expect(
      h.service.listReconciliationReports(query({ cursor: 'not-a-cursor' })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an impossible business date with 400', async () => {
    const h = build();
    await expect(
      h.service.listReconciliationReports(query({ businessDate: '2026-02-31' })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
