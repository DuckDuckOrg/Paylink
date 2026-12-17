import { jest } from '@jest/globals';
import request from 'supertest';
import { AppModule } from '../../../apps/s4-fraud-risk/src/app.module';
import { PrismaService } from '../../../apps/s4-fraud-risk/src/database/prisma.service';
import { FraudCheckService } from '../../../apps/s4-fraud-risk/src/fraud-checks/fraud-check.service';
import { StepUpVerificationPort } from '../../../apps/s4-fraud-risk/src/step-up/step-up-verification.port';
import { buildServiceHarness } from '../../harness';

const VALID_RULE = {
  verificationTier: 'BASIC',
  minPaymentEgp: '5.00',
  maxPaymentEgp: '1000.00',
  singlePaymentCapEgp: '500.00',
  dailyAllowanceEgp: '5000.00',
  effectiveFrom: '2026-12-05T09:00:00.000Z',
  effectiveTo: null,
};

const VIEW = {
  limitRuleId: '00000000-0000-4000-8000-000000000001',
  verificationTier: 'BASIC',
  version: 1,
  minPaymentEgp: '5.00',
  maxPaymentEgp: '1000.00',
  singlePaymentCapEgp: '500.00',
  dailyAllowanceEgp: '5000.00',
  effectiveFrom: '2026-12-05T09:00:00.000Z',
  effectiveTo: null,
  createdByStaffId: '00000000-0000-4000-8000-0000000000c1',
};

const STEP_UP_HEADERS = {
  'x-step-up-token': 'su_token',
  'x-actor-id': '00000000-0000-4000-8000-0000000000c1',
  'x-session-id': '00000000-0000-4000-8000-0000000000c2',
};

describe('F3 - FraudCheckController', () => {
  let app: import('@nestjs/common').INestApplication;
  let fraud: { listLimitRules: jest.Mock; createLimitRule: jest.Mock };
  let verification: { calls: unknown[]; verify: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    fraud = {
      listLimitRules: jest.fn(async () => ({ items: [], nextCursor: null })),
      createLimitRule: jest.fn(async () => VIEW),
    };
    verification = {
      calls: [],
      verify: jest.fn(async (input: unknown) => {
        verification.calls.push(input);
      }),
    };

    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [
        { token: FraudCheckService, value: fraud },
        { token: StepUpVerificationPort, value: verification },
      ],
    });
    app = built.app;
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /admin/limit-rules returns the documented envelope and delegates the query', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/v1/admin/limit-rules?verificationTier=BASIC&limit=10',
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
    expect(fraud.listLimitRules).toHaveBeenCalledWith(
      expect.objectContaining({ verificationTier: 'BASIC', limit: 10 }),
    );
  });

  it('GET /admin/limit-rules rejects an out-of-range limit before the service', async () => {
    fraud.listLimitRules.mockClear();
    const res = await request(app.getHttpServer()).get('/api/v1/admin/limit-rules?limit=0');

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(fraud.listLimitRules).not.toHaveBeenCalled();
  });

  it('POST /admin/limit-rules requires step-up', async () => {
    fraud.createLimitRule.mockClear();
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .send(VALID_RULE);

    expect(res.status).toBe(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 401, code: 'STEP_UP_REQUIRED' });
    expect(fraud.createLimitRule).not.toHaveBeenCalled();
  });

  it('POST /admin/limit-rules delegates the body and idempotency key after step-up', async () => {
    fraud.createLimitRule.mockClear();
    verification.calls.length = 0;
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .set(STEP_UP_HEADERS)
      .set('idempotency-key', 'idem-key-0001')
      .send(VALID_RULE);

    expect(res.status).toBe(201);
    expect(res.body).toEqual(VIEW);
    expect(verification.calls).toEqual([
      {
        token: 'su_token',
        action: 'LIMIT_RULE_CREATE',
        actorId: STEP_UP_HEADERS['x-actor-id'],
        sessionId: STEP_UP_HEADERS['x-session-id'],
      },
    ]);
    expect(fraud.createLimitRule).toHaveBeenCalledWith(
      expect.objectContaining({ verificationTier: 'BASIC', minPaymentEgp: '5.00' }),
      'idem-key-0001',
    );
  });

  it('POST /admin/limit-rules rejects invalid body before the service', async () => {
    fraud.createLimitRule.mockClear();
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .set(STEP_UP_HEADERS)
      .send({ verificationTier: 'GOLD' });

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(fraud.createLimitRule).not.toHaveBeenCalled();
  });

  it('POST /admin/limit-rules rejects a malformed idempotency key', async () => {
    fraud.createLimitRule.mockClear();
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .set(STEP_UP_HEADERS)
      .set('idempotency-key', 'short')
      .send(VALID_RULE);

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(fraud.createLimitRule).not.toHaveBeenCalled();
  });
});
