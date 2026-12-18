import { jest } from '@jest/globals';
import request from 'supertest';
import { AppModule } from '../../../apps/s3-payment-orchestration/src/app.module';
import { PrismaService } from '../../../apps/s3-payment-orchestration/src/database/prisma.service';
import { FeesCommissionsService } from '../../../apps/s3-payment-orchestration/src/fees-commissions/fees-commissions.service';
import { StepUpVerificationPort } from '../../../apps/s3-payment-orchestration/src/step-up/step-up-verification.port';
import { buildServiceHarness } from '../../harness';

const FEE_RULE = {
  billerId: '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11',
  formulaType: 'FLAT',
  flatAmountEgp: '2.00',
  effectiveFrom: '2026-12-05T09:00:00.000Z',
};
const PROMO = {
  billerId: '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11',
  name: 'Save 10',
  startsAt: '2026-12-05T09:00:00.000Z',
  endsAt: '2026-12-31T23:59:59.000Z',
  feeOverrideEgp: '10.00',
};
const STEP_UP_HEADERS = {
  'x-step-up-token': 'su_test',
  'x-actor-id': '00000000-0000-4000-8000-000000000001',
  'x-actor-type': 'STAFF',
  'x-session-id': '00000000-0000-4000-8000-000000000002',
};

describe('F3 - FeesCommissionsController', () => {
  let app: import('@nestjs/common').INestApplication;
  let svc: Record<string, jest.Mock>;

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    svc = {
      listFeeRules: jest.fn(async () => ({ items: [], nextCursor: null })),
      createFeeRule: jest.fn(async () => ({ feeRuleId: 'rule-1', version: 1 })),
      listPromotions: jest.fn(async () => ({ items: [], nextCursor: null })),
      createPromotion: jest.fn(async () => ({ promotionId: 'promo-1', status: 'ACTIVE' })),
      updatePromotion: jest.fn(async () => ({ promotionId: 'p1', status: 'DISABLED' })),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [
        { token: FeesCommissionsService, value: svc },
        {
          token: StepUpVerificationPort,
          value: { verify: jest.fn(async () => undefined) },
        },
      ],
    });
    app = built.app;
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /admin/fee-rules returns paginated envelope', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/admin/fee-rules');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });
  it('GET /admin/fee-rules delegates query', async () => {
    svc.listFeeRules.mockResolvedValueOnce({ items: [], nextCursor: null });
    const res = await request(app.getHttpServer()).get(
      '/api/v1/admin/fee-rules?billerId=3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11',
    );
    expect(res.status).toBe(200);
    expect(svc.listFeeRules).toHaveBeenCalledWith(
      expect.objectContaining({ billerId: '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11' }),
    );
  });

  it('POST /admin/fee-rules delegates body, actor and idempotency key after step-up', async () => {
    svc.createFeeRule.mockClear();
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/fee-rules')
      .set(STEP_UP_HEADERS)
      .set('idempotency-key', 'fee-rule-key-1')
      .send(FEE_RULE);
    expect(res.status).toBe(201);
    expect(svc.createFeeRule).toHaveBeenCalledWith(
      expect.objectContaining({ billerId: FEE_RULE.billerId, formulaType: 'FLAT' }),
      { actorId: STEP_UP_HEADERS['x-actor-id'], actorType: 'STAFF' },
      'fee-rule-key-1',
    );
  });
  it('POST /admin/fee-rules rejects invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/fee-rules')
      .set(STEP_UP_HEADERS)
      .send({ serviceType: 'ELECTRICITY' });
    expect(res.status).toBe(400);
  });
  it('POST /admin/fee-rules rejects malformed idempotency key', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/fee-rules')
      .set(STEP_UP_HEADERS)
      .set('idempotency-key', 'bad')
      .send(FEE_RULE);
    expect(res.status).toBe(400);
  });

  it('GET /admin/promotions returns paginated envelope', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/admin/promotions');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });
  it('GET /admin/promotions delegates query', async () => {
    svc.listPromotions.mockResolvedValueOnce({ items: [], nextCursor: null });
    const res = await request(app.getHttpServer()).get('/api/v1/admin/promotions?status=ACTIVE');
    expect(res.status).toBe(200);
    expect(svc.listPromotions).toHaveBeenCalledWith(expect.objectContaining({ status: 'ACTIVE' }));
  });

  it('POST /admin/promotions delegates body, actor and idempotency key after step-up', async () => {
    svc.createPromotion.mockClear();
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/promotions')
      .set(STEP_UP_HEADERS)
      .set('idempotency-key', 'promo-key-1')
      .send(PROMO);
    expect(res.status).toBe(201);
    expect(svc.createPromotion).toHaveBeenCalledWith(
      expect.objectContaining({ billerId: PROMO.billerId, name: 'Save 10' }),
      { actorId: STEP_UP_HEADERS['x-actor-id'], actorType: 'STAFF' },
      'promo-key-1',
    );
  });
  it('POST /admin/promotions rejects invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/promotions')
      .set(STEP_UP_HEADERS)
      .send({ code: 'X' });
    expect(res.status).toBe(400);
  });

  it('PATCH /admin/promotions/:promotionId requires step-up', async () => {
    const res = await request(app.getHttpServer())
      .patch('/api/v1/admin/promotions/p1')
      .send({ status: 'DISABLED' });
    expect(res.status).toBe(401);
  });
  it('PATCH /admin/promotions/:promotionId delegates params, body and actor', async () => {
    svc.updatePromotion.mockResolvedValueOnce({ id: 'p1' });
    const res = await request(app.getHttpServer())
      .patch('/api/v1/admin/promotions/p1')
      .set(STEP_UP_HEADERS)
      .send({ status: 'DISABLED' });
    expect(res.status).toBe(200);
    expect(svc.updatePromotion).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ status: 'DISABLED' }),
      { actorId: STEP_UP_HEADERS['x-actor-id'], actorType: 'STAFF' },
    );
  });
});
