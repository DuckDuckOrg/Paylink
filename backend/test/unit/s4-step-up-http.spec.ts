import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { configureApp } from '@paylink/platform';
import request from 'supertest';
import { FraudCheckController } from '../../apps/s4-fraud-risk/src/fraud-checks/fraud-check.controller';
import { FraudCheckService } from '../../apps/s4-fraud-risk/src/fraud-checks/fraud-check.service';
import { StepUpGuard } from '../../apps/s4-fraud-risk/src/step-up/step-up.guard';
import {
  StepUpVerificationPort,
  type StepUpVerificationInput,
} from '../../apps/s4-fraud-risk/src/step-up/step-up-verification.port';

class FakeVerification extends StepUpVerificationPort {
  readonly calls: StepUpVerificationInput[] = [];
  error?: Error;

  async verify(input: StepUpVerificationInput): Promise<void> {
    this.calls.push(input);
    if (this.error) throw this.error;
  }
}

const RULE = {
  verificationTier: 'BASIC',
  minPaymentEgp: '5.00',
  maxPaymentEgp: '1000.00',
  singlePaymentCapEgp: '500.00',
  dailyAllowanceEgp: '5000.00',
  effectiveFrom: '2026-12-05T00:00:00.000Z',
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
  effectiveFrom: '2026-12-05T00:00:00.000Z',
  effectiveTo: null,
  createdByStaffId: '00000000-0000-4000-8000-0000000000c1',
};

describe('S4 step-up enforcement over HTTP', () => {
  let app: INestApplication;
  let verification: FakeVerification;
  let createLimitRule: jest.Mock;
  let listLimitRules: jest.Mock;

  const headers = {
    'x-step-up-token': 'su_token',
    'x-actor-id': '00000000-0000-4000-8000-0000000000c1',
    'x-session-id': '00000000-0000-4000-8000-0000000000c2',
  };

  beforeEach(async () => {
    verification = new FakeVerification();
    createLimitRule = jest.fn().mockResolvedValue(VIEW);
    listLimitRules = jest.fn().mockResolvedValue({ items: [], nextCursor: null });

    const moduleRef = await Test.createTestingModule({
      controllers: [FraudCheckController],
      providers: [
        {
          provide: FraudCheckService,
          useValue: { createLimitRule, listLimitRules },
        },
        { provide: StepUpVerificationPort, useValue: verification },
        { provide: APP_GUARD, useClass: StepUpGuard },
        Reflector,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('rejects a missing step-up token before the operation runs', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .send(RULE);

    expect(response.status).toBe(401);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body.code).toBe('STEP_UP_REQUIRED');
    expect(createLimitRule).not.toHaveBeenCalled();
    expect(verification.calls).toEqual([]);
  });

  it('rejects a request without trusted actor or session context', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .set('x-step-up-token', 'su_token')
      .send(RULE);

    expect(response.status).toBe(403);
    expect(createLimitRule).not.toHaveBeenCalled();
    expect(verification.calls).toEqual([]);
  });

  it('binds verification to LIMIT_RULE_CREATE, actor and session', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .set(headers)
      .send(RULE);

    expect(response.status).toBe(201);
    expect(verification.calls).toEqual([
      {
        token: 'su_token',
        action: 'LIMIT_RULE_CREATE',
        actorId: headers['x-actor-id'],
        sessionId: headers['x-session-id'],
      },
    ]);
    expect(createLimitRule).toHaveBeenCalledTimes(1);
  });

  it('maps a consumed or invalid token to 401 STEP_UP_REQUIRED', async () => {
    verification.error = new UnauthorizedException({
      message: 'Invalid, expired or already used step-up token.',
      code: 'STEP_UP_REQUIRED',
    });

    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .set(headers)
      .send(RULE);

    expect(response.status).toBe(401);
    expect(response.body.code).toBe('STEP_UP_REQUIRED');
    expect(createLimitRule).not.toHaveBeenCalled();
  });

  it('maps a principal or action mismatch to 403 and does not execute', async () => {
    verification.error = new ForbiddenException('mismatch');

    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .set(headers)
      .send(RULE);

    expect(response.status).toBe(403);
    expect(createLimitRule).not.toHaveBeenCalled();
    expect(verification.calls[0].action).toBe('LIMIT_RULE_CREATE');
  });

  it('fails closed when S1 is unavailable', async () => {
    verification.error = new ServiceUnavailableException('S1 down');

    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .set(headers)
      .send(RULE);

    expect(response.status).toBe(503);
    expect(createLimitRule).not.toHaveBeenCalled();
  });

  it('does not let one consumed token authorize a second create', async () => {
    const first = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .set(headers)
      .send(RULE);
    expect(first.status).toBe(201);

    verification.error = new UnauthorizedException({
      message: 'Invalid, expired or already used step-up token.',
      code: 'STEP_UP_REQUIRED',
    });
    const second = await request(app.getHttpServer())
      .post('/api/v1/admin/limit-rules')
      .set(headers)
      .send(RULE);

    expect(second.status).toBe(401);
    expect(createLimitRule).toHaveBeenCalledTimes(1);
  });

  it('leaves GET /admin/limit-rules unaffected', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/admin/limit-rules');

    expect(response.status).toBe(200);
    expect(listLimitRules).toHaveBeenCalledTimes(1);
    expect(verification.calls).toEqual([]);
  });
});
