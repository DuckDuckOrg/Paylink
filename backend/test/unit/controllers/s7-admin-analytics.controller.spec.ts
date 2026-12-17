import { jest } from '@jest/globals';
import request from 'supertest';
import { AppModule } from '../../../apps/s7-reconciliation/src/app.module';
import { PrismaService } from '../../../apps/s7-reconciliation/src/database/prisma.service';
import { AdminAnalyticsService } from '../../../apps/s7-reconciliation/src/admin-analytics/admin-analytics.service';
import { buildServiceHarness } from '../../harness';

describe('F3 - AdminAnalyticsController', () => {
  let app: import('@nestjs/common').INestApplication;
  let service: { getDailyTotals: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    service = {
      getDailyTotals: jest.fn(async () => ({
        businessDate: '2026-12-05',
        billerId: null,
        asOf: null,
        lagSeconds: null,
        paymentCount: 0,
        paymentAmountEgp: '0.00',
        feeEgp: '0.00',
        commissionEgp: '0.00',
        failureCount: 0,
        failureAmountEgp: '0.00',
      })),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: AdminAnalyticsService, value: service }],
    });
    app = built.app;
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /admin/analytics/daily-totals delegates date and biller', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/admin/analytics/daily-totals?date=2026-12-05&billerId=3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11',
    );

    expect(res.status).toBe(200);
    expect(service.getDailyTotals).toHaveBeenCalledWith(
      expect.objectContaining({
        date: '2026-12-05',
        billerId: '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11',
      }),
    );
  });

  it('GET /admin/analytics/daily-totals rejects a missing date', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/admin/analytics/daily-totals');

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(service.getDailyTotals).not.toHaveBeenCalled();
  });

  it('GET /admin/analytics/daily-totals rejects a malformed date', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/admin/analytics/daily-totals?date=12-05-2026',
    );

    expect(res.status).toBe(400);
    expect(service.getDailyTotals).not.toHaveBeenCalled();
  });

  it('GET /admin/analytics/daily-totals rejects an invalid biller id', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/admin/analytics/daily-totals?date=2026-12-05&billerId=nope',
    );

    expect(res.status).toBe(400);
    expect(service.getDailyTotals).not.toHaveBeenCalled();
  });

  it('GET /admin/analytics/daily-totals returns a null watermark for an empty day', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/admin/analytics/daily-totals?date=2026-12-05',
    );

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ asOf: null, lagSeconds: null });
  });
});
