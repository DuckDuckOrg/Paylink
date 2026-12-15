import { jest } from '@jest/globals';
import request from 'supertest';
import { AppModule } from '../../../apps/s2-account-ledger/src/app.module';
import { PrismaService } from '../../../apps/s2-account-ledger/src/database/prisma.service';
import { AccountBlockService } from '../../../apps/s2-account-ledger/src/account-ledger/account-block-service.service';
import { buildServiceHarness } from '../../harness';

describe('F3 - InternalAccountBlockController', () => {
  let app: import('@nestjs/common').INestApplication;
  let svc: { isBlocked: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    svc = { isBlocked: jest.fn(async () => false) };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: AccountBlockService, value: svc }],
    });
    app = built.app;
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /internal/accounts/:accountId/block-status returns block state', async () => {
    svc.isBlocked.mockResolvedValueOnce(true);
    const res = await request(app.getHttpServer()).get(
      '/api/v1/internal/accounts/acc-1/block-status?subjectType=CUSTOMER',
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ blocked: true });
    expect(svc.isBlocked).toHaveBeenCalledWith('CUSTOMER', 'acc-1');
  });

  it('GET /internal/accounts/:accountId/block-status rejects invalid subjectType', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/internal/accounts/acc-1/block-status?subjectType=NOPE',
    );
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });
});
