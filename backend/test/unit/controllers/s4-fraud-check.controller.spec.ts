import { jest } from '@jest/globals';
import { NotImplementedException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s4-fraud-risk/src/app.module';
import { PrismaService } from '../../../apps/s4-fraud-risk/src/database/prisma.service';
import { FraudCheckService } from '../../../apps/s4-fraud-risk/src/fraud-checks/fraud-check.service';
import { buildServiceHarness } from '../../harness';

const VALID_RULE = {
  verificationTier: 'BASIC',
  minPaymentEgp: '1.00',
  maxPaymentEgp: '100.00',
  singlePaymentCapEgp: '50.00',
  dailyAllowanceEgp: '500.00',
  effectiveFrom: '2026-12-05T09:00:00.000Z',
};

describe('F3 - FraudCheckController', () => {
  let app: import('@nestjs/common').INestApplication;
  let fraud: { listLimitRules: jest.Mock; createLimitRule: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    fraud = {
      listLimitRules: jest.fn(async () => {
        throw new NotImplementedException('limit-rules.list');
      }),
      createLimitRule: jest.fn(async () => {
        throw new NotImplementedException('limit-rules.create');
      }),
    };

    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [{ token: FraudCheckService, value: fraud }],
    });
    app = built.app;
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /admin/limit-rules returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/admin/limit-rules');
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'limit-rules.list',
      instance: '/api/v1/admin/limit-rules',
    });
  });

  it('GET /admin/limit-rules delegates query to service', async () => {
    fraud.listLimitRules.mockResolvedValueOnce({ items: [], total: 0 });
    const res = await request(app.getHttpServer()).get(
      '/api/v1/admin/limit-rules?verificationTier=BASIC',
    );
    expect(res.status).toBe(200);
    expect(fraud.listLimitRules).toHaveBeenCalledWith(
      expect.objectContaining({ verificationTier: 'BASIC' }),
    );
  });

  it('POST /admin/limit-rules returns 501 stub problem+json', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .send(VALID_RULE);
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      detail: 'limit-rules.create',
      instance: '/api/v1/admin/limit-rules',
    });
  });

  it('POST /admin/limit-rules rejects invalid body before service', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .send({ verificationTier: 'GOLD' });
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(fraud.createLimitRule).not.toHaveBeenCalledWith({ verificationTier: 'GOLD' });
  });
});
