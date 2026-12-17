import { jest } from '@jest/globals';
import request from 'supertest';
import { AppModule } from '../../../apps/s2-account-ledger/src/app.module';
import { PrismaService } from '../../../apps/s2-account-ledger/src/database/prisma.service';
import { AuditTrailService } from '../../../apps/s2-account-ledger/src/audit-trail/audit-trail.service';
import { buildServiceHarness } from '../../harness';

const UUID = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';
const headers = {
  'x-actor-id': UUID,
  'x-actor-type': 'STAFF',
  'x-actor-roles': 'SUPPORT',
  'x-session-id': 'session-1',
};

describe('F3 - AuditController', () => {
  let app: import('@nestjs/common').INestApplication;
  let svc: { searchAuditRecords: jest.Mock; getAuditRecord: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    svc = {
      searchAuditRecords: jest.fn(async () => ({ items: [], nextCursor: null })),
      getAuditRecord: jest.fn(async () => ({ auditId: UUID })),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: AuditTrailService, value: svc }],
    });
    app = built.app;
  });
  beforeEach(() => {
    jest.clearAllMocks();
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /audit-records delegates query and actor', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/audit-records?actorId=${UUID}`)
      .set(headers);
    expect(res.status).toBe(200);
    expect(svc.searchAuditRecords).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: UUID }),
      expect.objectContaining({ actorId: UUID, actorType: 'STAFF' }),
    );
  });

  it('GET /audit-records rejects a missing actor context', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/audit-records');
    expect(res.status).toBe(401);
    expect(svc.searchAuditRecords).not.toHaveBeenCalled();
  });

  it('GET /audit-records/:auditId delegates auditId and actor', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/audit-records/${UUID}`)
      .set(headers);
    expect(res.status).toBe(200);
    expect(svc.getAuditRecord).toHaveBeenCalledWith(
      UUID,
      expect.objectContaining({ actorId: UUID }),
    );
  });

  it('GET /audit-records/:auditId rejects a non-UUID id', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/audit-records/a-1').set(headers);
    expect(res.status).toBe(400);
  });
});
