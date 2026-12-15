import { jest } from '@jest/globals';
import { NotImplementedException } from '@nestjs/common';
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
      getDailyTotals: jest.fn(async () => {
        throw new NotImplementedException('analytics.dailyTotals');
      }),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: AdminAnalyticsService, value: service }],
    });
    app = built.app;
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /admin/analytics/daily-totals returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/admin/analytics/daily-totals?date=2026-12-05',
    );
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'analytics.dailyTotals',
      instance: '/api/v1/admin/analytics/daily-totals?date=2026-12-05',
    });
  });

  it('GET /admin/analytics/daily-totals rejects missing required date', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/admin/analytics/daily-totals');
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });
});
