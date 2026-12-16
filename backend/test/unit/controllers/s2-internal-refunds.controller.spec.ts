import { jest } from '@jest/globals';
import { NotImplementedException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s2-account-ledger/src/app.module';
import { PrismaService } from '../../../apps/s2-account-ledger/src/database/prisma.service';
import { RefundService } from '../../../apps/s2-account-ledger/src/account-ledger/refund-service.service';
import { buildServiceHarness } from '../../harness';

describe('F3 - InternalRefundsController', () => {
  let app: import('@nestjs/common').INestApplication;
  let svc: { notImplemented: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    svc = {
      notImplemented: jest.fn(() => {
        throw new NotImplementedException('refunds.credit');
      }),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: RefundService, value: svc }],
    });
    app = built.app;
  });
  afterAll(async () => {
    await app.close();
  });

  it('POST /internal/refunds/:refundRequestId/credit returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/internal/refunds/r-1/credit');
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'refunds.credit',
      instance: '/api/v1/internal/refunds/r-1/credit',
    });
  });

  it('POST /internal/refunds/:refundRequestId/credit delegates refundRequestId', async () => {
    svc.notImplemented.mockImplementationOnce(() => ({ credited: true }));
    const res = await request(app.getHttpServer()).post('/api/v1/internal/refunds/r-1/credit');
    expect(res.status).toBe(200);
    expect(svc.notImplemented).toHaveBeenCalledWith('refunds.credit');
  });
});
