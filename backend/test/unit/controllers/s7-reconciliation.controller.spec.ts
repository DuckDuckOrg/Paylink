import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s7-reconciliation/src/app.module';
import { PrismaService } from '../../../apps/s7-reconciliation/src/database/prisma.service';
import { ReconciliationService } from '../../../apps/s7-reconciliation/src/reconciliation/reconciliation.service';
import { buildServiceHarness } from '../../harness';

const RUN_ID = '77777777-7777-4777-8777-777777777777';

describe('F3 - ReconciliationController', () => {
  let app: import('@nestjs/common').INestApplication;
  let service: {
    listReconciliationReports: jest.Mock;
    getReconciliationReport: jest.Mock;
    listReconciliationDiscrepancies: jest.Mock;
  };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    service = {
      listReconciliationReports: jest.fn(async () => ({ items: [], nextCursor: null, total: 0 })),
      getReconciliationReport: jest.fn(async () => ({ runId: RUN_ID })),
      listReconciliationDiscrepancies: jest.fn(async () => ({
        items: [],
        nextCursor: null,
        total: 0,
      })),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: ReconciliationService, value: service }],
    });
    app = built.app;
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /reconciliation/reports delegates the query filters', async () => {
    const res = await request(app.getHttpServer()).get(
      `/api/v1/reconciliation/reports?businessDate=2026-12-03&billerId=3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11&status=COMPLETED&limit=10`,
    );

    expect(res.status).toBe(200);
    expect(service.listReconciliationReports).toHaveBeenCalledWith(
      expect.objectContaining({
        businessDate: '2026-12-03',
        billerId: '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11',
        status: 'COMPLETED',
        limit: 10,
      }),
    );
  });

  it('GET /reconciliation/reports rejects an unknown status', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/reconciliation/reports?status=NOPE',
    );

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(service.listReconciliationReports).not.toHaveBeenCalled();
  });

  it('GET /reconciliation/reports rejects an invalid biller id', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/reconciliation/reports?billerId=nope',
    );

    expect(res.status).toBe(400);
    expect(service.listReconciliationReports).not.toHaveBeenCalled();
  });

  it('GET /reconciliation/reports enforces the limit bounds', async () => {
    const low = await request(app.getHttpServer()).get('/api/v1/reconciliation/reports?limit=0');
    const high = await request(app.getHttpServer()).get('/api/v1/reconciliation/reports?limit=101');
    const max = await request(app.getHttpServer()).get('/api/v1/reconciliation/reports?limit=100');

    expect(low.status).toBe(400);
    expect(high.status).toBe(400);
    expect(max.status).toBe(200);
  });

  it('GET /reconciliation/reports/:runId delegates a UUID', async () => {
    const res = await request(app.getHttpServer()).get(`/api/v1/reconciliation/reports/${RUN_ID}`);

    expect(res.status).toBe(200);
    expect(service.getReconciliationReport).toHaveBeenCalledWith(RUN_ID);
  });

  it('GET /reconciliation/reports/:runId rejects a non-UUID', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/reconciliation/reports/run-1');

    expect(res.status).toBe(400);
    expect(service.getReconciliationReport).not.toHaveBeenCalled();
  });

  it('GET /reconciliation/reports/:runId maps a missing run to 404', async () => {
    service.getReconciliationReport.mockRejectedValueOnce(
      new NotFoundException('Reconciliation run not found'),
    );
    const res = await request(app.getHttpServer()).get(`/api/v1/reconciliation/reports/${RUN_ID}`);

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('GET /reconciliation/discrepancies delegates the query filters', async () => {
    const res = await request(app.getHttpServer()).get(
      `/api/v1/reconciliation/discrepancies?runId=${RUN_ID}&status=OPEN&type=MISSING&paymentRef=PL-1`,
    );

    expect(res.status).toBe(200);
    expect(service.listReconciliationDiscrepancies).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: RUN_ID,
        status: 'OPEN',
        type: 'MISSING',
        paymentRef: 'PL-1',
      }),
    );
  });

  it('GET /reconciliation/discrepancies rejects a non-UUID runId', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/reconciliation/discrepancies?runId=nope',
    );

    expect(res.status).toBe(400);
    expect(service.listReconciliationDiscrepancies).not.toHaveBeenCalled();
  });
});
