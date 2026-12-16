import { jest } from '@jest/globals';
import { NotImplementedException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s2-account-ledger/src/app.module';
import { PrismaService } from '../../../apps/s2-account-ledger/src/database/prisma.service';
import { AuditTrailService } from '../../../apps/s2-account-ledger/src/audit-trail/audit-trail.service';
import { buildServiceHarness } from '../../harness';

const notImpl = (msg: string) => new NotImplementedException(msg);

describe('F3 - AuditController', () => {
  let app: import('@nestjs/common').INestApplication;
  let svc: { searchAuditRecords: jest.Mock; getAuditRecord: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    svc = {
      searchAuditRecords: jest.fn(async () => {
        throw notImpl('audit.search');
      }),
      getAuditRecord: jest.fn(async () => {
        throw notImpl('audit.get');
      }),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: AuditTrailService, value: svc }],
    });
    app = built.app;
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /audit-records returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/audit-records');
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'audit.search',
      instance: '/api/v1/audit-records',
    });
  });
  it('GET /audit-records delegates query', async () => {
    svc.searchAuditRecords.mockResolvedValueOnce({ items: [] });
    const res = await request(app.getHttpServer()).get(
      '/api/v1/audit-records?actorId=3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11',
    );
    expect(res.status).toBe(200);
    expect(svc.searchAuditRecords).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11' }),
    );
  });

  it('GET /audit-records/:auditId returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/audit-records/a-1');
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'audit.get',
      instance: '/api/v1/audit-records/a-1',
    });
  });
  it('GET /audit-records/:auditId delegates auditId', async () => {
    svc.getAuditRecord.mockResolvedValueOnce({ id: 'a-1' });
    const res = await request(app.getHttpServer()).get('/api/v1/audit-records/a-1');
    expect(res.status).toBe(200);
    expect(svc.getAuditRecord).toHaveBeenCalledWith('a-1');
  });
});
