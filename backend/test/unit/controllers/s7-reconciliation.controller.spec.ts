import { jest } from '@jest/globals';
import { NotImplementedException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s7-reconciliation/src/app.module';
import { PrismaService } from '../../../apps/s7-reconciliation/src/database/prisma.service';
import { ReconciliationService } from '../../../apps/s7-reconciliation/src/reconciliation/reconciliation.service';
import { buildServiceHarness } from '../../harness';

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
      listReconciliationReports: jest.fn(async () => {
        throw new NotImplementedException('reconciliation.reports.list');
      }),
      getReconciliationReport: jest.fn(async () => {
        throw new NotImplementedException('reconciliation.reports.get');
      }),
      listReconciliationDiscrepancies: jest.fn(async () => {
        throw new NotImplementedException('reconciliation.discrepancies.list');
      }),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: ReconciliationService, value: service }],
    });
    app = built.app;
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /reconciliation/reports returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/reconciliation/reports');
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'reconciliation.reports.list',
      instance: '/api/v1/reconciliation/reports',
    });
  });
  it('GET /reconciliation/reports delegates query', async () => {
    service.listReconciliationReports.mockResolvedValueOnce({ items: [] });
    const res = await request(app.getHttpServer()).get(
      '/api/v1/reconciliation/reports?billerId=3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11',
    );
    expect(res.status).toBe(200);
    expect(service.listReconciliationReports).toHaveBeenCalledWith(
      expect.objectContaining({ billerId: '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11' }),
    );
  });

  it('GET /reconciliation/reports/:runId returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/reconciliation/reports/run-1');
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'reconciliation.reports.get',
      instance: '/api/v1/reconciliation/reports/run-1',
    });
  });
  it('GET /reconciliation/reports/:runId delegates runId', async () => {
    service.getReconciliationReport.mockResolvedValueOnce({ id: 'run-1' });
    const res = await request(app.getHttpServer()).get('/api/v1/reconciliation/reports/run-1');
    expect(res.status).toBe(200);
    expect(service.getReconciliationReport).toHaveBeenCalledWith('run-1');
  });

  it('GET /reconciliation/discrepancies returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/reconciliation/discrepancies');
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'reconciliation.discrepancies.list',
      instance: '/api/v1/reconciliation/discrepancies',
    });
  });
  it('GET /reconciliation/discrepancies delegates query', async () => {
    service.listReconciliationDiscrepancies.mockResolvedValueOnce({ items: [] });
    const res = await request(app.getHttpServer()).get(
      '/api/v1/reconciliation/discrepancies?runId=3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11',
    );
    expect(res.status).toBe(200);
    expect(service.listReconciliationDiscrepancies).toHaveBeenCalledWith(
      expect.objectContaining({ runId: '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11' }),
    );
  });
});
