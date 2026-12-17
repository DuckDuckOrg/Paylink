import request from 'supertest';
import { AppModule } from '../../apps/s7-reconciliation/src/app.module';
import { PrismaService } from '../../apps/s7-reconciliation/src/database/prisma.service';
import { ReconciliationRunRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-run.repository';
import { ReconciliationDiscrepancyRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-discrepancy.repository';
import { encodeCursor } from '../../apps/s7-reconciliation/src/common/keyset-cursor';
import { buildServiceHarness } from '../harness';
import {
  FakeReconciliationDiscrepancyRepository,
  FakeReconciliationRunRepository,
  makeRun,
} from '../harness/s7-fakes';

const RUN_ID = '77777777-7777-4777-8777-777777777777';

describe('F3 - S7 reconciliation cursor HTTP behavior', () => {
  let app: import('@nestjs/common').INestApplication;
  let runs: FakeReconciliationRunRepository;

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    runs = new FakeReconciliationRunRepository();
    runs.seed(makeRun({ runNo: 1 }));
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [
        { token: ReconciliationRunRepository, value: runs },
        {
          token: ReconciliationDiscrepancyRepository,
          value: new FakeReconciliationDiscrepancyRepository(),
        },
      ],
    });
    app = built.app;
  });

  afterAll(async () => {
    await app.close();
  });

  it('pages a valid request through the real service', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/reconciliation/reports');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1 });
    expect(res.body.items).toHaveLength(1);
  });

  it('rejects an expired cursor with 400', async () => {
    const cursor = encodeCursor(
      'reconciliation.reports',
      { at: new Date('2026-12-04T02:00:00.000Z'), id: RUN_ID },
      new Date(Date.now() - 25 * 60 * 60 * 1000),
    );
    const res = await request(app.getHttpServer()).get(
      `/api/v1/reconciliation/reports?cursor=${cursor}`,
    );

    expect(res.status).toBe(400);
    expect(res.body.detail).toBe('cursor has expired');
  });

  it('rejects a cursor issued for another endpoint', async () => {
    const cursor = encodeCursor('reconciliation.discrepancies', {
      at: new Date('2026-12-04T02:00:00.000Z'),
      id: RUN_ID,
    });
    const res = await request(app.getHttpServer()).get(
      `/api/v1/reconciliation/reports?cursor=${cursor}`,
    );

    expect(res.status).toBe(400);
    expect(res.body.detail).toBe('cursor is invalid');
  });

  it('enforces the limit bounds at the edge', async () => {
    const low = await request(app.getHttpServer()).get('/api/v1/reconciliation/reports?limit=0');
    const high = await request(app.getHttpServer()).get('/api/v1/reconciliation/reports?limit=101');

    expect(low.status).toBe(400);
    expect(high.status).toBe(400);
  });
});
