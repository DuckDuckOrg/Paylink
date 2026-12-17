import { BadRequestException } from '@nestjs/common';
import { ReconciliationService } from '../../apps/s7-reconciliation/src/reconciliation/reconciliation.service';
import { ReportGenerator } from '../../apps/s7-reconciliation/src/reconciliation/report-generator.service';
import type { DiscrepanciesQueryDto } from '../../apps/s7-reconciliation/src/reconciliation/dto/reconciliation.dto';
import {
  FakeReconciliationDiscrepancyRepository,
  FakeReconciliationRunRepository,
  makeDiscrepancy,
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

const query = (overrides: Partial<DiscrepanciesQueryDto> = {}): DiscrepanciesQueryDto =>
  ({ limit: 25, ...overrides }) as DiscrepanciesQueryDto;

describe('S7-RECON-03 - list reconciliation discrepancies', () => {
  it('applies each filter independently', async () => {
    const h = build();
    const runId = '55555555-5555-4555-8555-555555555555';
    const target = makeDiscrepancy({
      runId,
      status: 'RESOLVED',
      discrepancyType: 'AMOUNT_MISMATCH',
      paymentRef: 'PL-2026-000999',
    });
    h.discrepancies.seed(target, makeDiscrepancy({ runId: runId, status: 'OPEN' }));

    await expect(
      h.service.listReconciliationDiscrepancies(query({ runId })),
    ).resolves.toMatchObject({ total: 2 });
    await expect(
      h.service.listReconciliationDiscrepancies(query({ status: 'RESOLVED' })),
    ).resolves.toMatchObject({ total: 1 });
    await expect(
      h.service.listReconciliationDiscrepancies(query({ type: 'AMOUNT_MISMATCH' })),
    ).resolves.toMatchObject({ total: 1 });
    await expect(
      h.service.listReconciliationDiscrepancies(query({ paymentRef: 'PL-2026-000999' })),
    ).resolves.toMatchObject({ total: 1 });
  });

  it('combines filters on the data and count queries', async () => {
    const h = build();
    const target = makeDiscrepancy({
      status: 'OPEN',
      discrepancyType: 'MISSING',
      paymentRef: 'PL-1',
    });
    h.discrepancies.seed(target, makeDiscrepancy({ status: 'RESOLVED' }));

    const page = await h.service.listReconciliationDiscrepancies(
      query({ status: 'OPEN', type: 'MISSING', paymentRef: 'PL-1' }),
    );

    expect(page.total).toBe(1);
    expect(page.items[0].discrepancyId).toBe(target.discrepancyId);
    expect(h.discrepancies.lastCount).toEqual({
      runId: undefined,
      status: 'OPEN',
      discrepancyType: 'MISSING',
      paymentRef: 'PL-1',
    });
  });

  it('returns an empty page', async () => {
    const h = build();
    await expect(h.service.listReconciliationDiscrepancies(query())).resolves.toEqual({
      items: [],
      nextCursor: null,
      total: 0,
    });
  });

  it('pages stably and returns the explicit view', async () => {
    const h = build();
    const base = new Date('2026-12-04T02:00:00.000Z');
    for (let index = 0; index < 3; index += 1) {
      h.discrepancies.seed(
        makeDiscrepancy({
          detectedAt: new Date(base.getTime() + index * 60_000),
          status: index === 0 ? 'RESOLVED' : 'OPEN',
        }),
      );
    }

    const first = await h.service.listReconciliationDiscrepancies(query({ limit: 2 }));
    expect(first.items).toHaveLength(2);
    expect(first.total).toBe(3);
    expect(first.items[0]).not.toHaveProperty('billerId');
    expect(first.items[0].detectedAt).toBe('2026-12-04T02:02:00.000Z');

    const second = await h.service.listReconciliationDiscrepancies(
      query({ limit: 2, cursor: first.nextCursor ?? undefined }),
    );
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect(second.total).toBe(3);
    expect(second.items[0].detectedAt).toBe('2026-12-04T02:00:00.000Z');
  });

  it('breaks detectedAt ties by discrepancyId desc', async () => {
    const h = build();
    const detectedAt = new Date('2026-12-04T02:00:00.000Z');
    const low = makeDiscrepancy({
      detectedAt,
      discrepancyId: '11111111-1111-4111-8111-111111111111',
    });
    const high = makeDiscrepancy({
      detectedAt,
      discrepancyId: '22222222-2222-4222-8222-222222222222',
    });
    h.discrepancies.seed(low, high);

    const page = await h.service.listReconciliationDiscrepancies(query());
    expect(page.items.map((item) => item.discrepancyId)).toEqual([
      high.discrepancyId,
      low.discrepancyId,
    ]);
  });

  it('rejects an invalid cursor with 400', async () => {
    const h = build();
    await expect(
      h.service.listReconciliationDiscrepancies(query({ cursor: 'broken' })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
