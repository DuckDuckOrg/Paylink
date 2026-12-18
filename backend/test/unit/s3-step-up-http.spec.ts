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
import { PaymentsController } from '../../apps/s3-payment-orchestration/src/payments/payments.controller';
import { PaymentsService } from '../../apps/s3-payment-orchestration/src/payments/payments.service';
import { ActorContextPort } from '../../apps/s3-payment-orchestration/src/payments/ports/actor-context.port';
import { PaymentActorGuard } from '../../apps/s3-payment-orchestration/src/payments/payment-actor.guard';
import { StepUpGuard } from '../../apps/s3-payment-orchestration/src/step-up/step-up.guard';
import { StepUpVerificationPort } from '../../apps/s3-payment-orchestration/src/step-up/step-up-verification.port';

class FakeVerification extends StepUpVerificationPort {
  readonly calls: Array<{ token: string; action: string; actorId: string; sessionId: string }> = [];
  error?: Error;

  async verify(input: {
    token: string;
    action: string;
    actorId: string;
    sessionId: string;
  }): Promise<void> {
    this.calls.push(input);
    if (this.error) throw this.error;
  }
}

describe('S3 step-up enforcement over HTTP', () => {
  let app: INestApplication;
  let verification: FakeVerification;
  let approveRefund: jest.Mock;
  let rejectRefund: jest.Mock;
  let resolveUnknownPayment: jest.Mock;
  let searchPayments: jest.Mock;

  const REFUND_ID = '7c1d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e22';
  const ACTOR_ID = '00000000-0000-4000-8000-000000000001';

  const headers = {
    'x-step-up-token': 'su_token',
    'x-actor-id': ACTOR_ID,
    'x-actor-type': 'STAFF',
    'x-actor-roles': 'SUPPORT',
    'x-session-id': 'session-1',
  };

  beforeEach(async () => {
    verification = new FakeVerification();
    approveRefund = jest.fn().mockResolvedValue({ ok: 'approved' });
    rejectRefund = jest.fn().mockResolvedValue({ ok: 'rejected' });
    resolveUnknownPayment = jest.fn().mockResolvedValue({ ok: 'resolved' });
    searchPayments = jest.fn().mockResolvedValue({ items: [], nextCursor: null });

    const moduleRef = await Test.createTestingModule({
      controllers: [PaymentsController],
      providers: [
        {
          provide: PaymentsService,
          useValue: { approveRefund, rejectRefund, resolveUnknownPayment, searchPayments },
        },
        { provide: StepUpVerificationPort, useValue: verification },
        {
          provide: ActorContextPort,
          useValue: {
            current: async () => ({
              actorId: '00000000-0000-4000-8000-000000000001',
              actorType: 'STAFF',
              sessionId: 'session-1',
              roles: ['SUPPORT'],
            }),
          },
        },
        PaymentActorGuard,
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
      .post(`/api/v1/refunds/${REFUND_ID}/approve`)
      .send({ reason: 'duplicate bill' });

    expect(response.status).toBe(401);
    expect(approveRefund).not.toHaveBeenCalled();
    expect(verification.calls).toEqual([]);
  });

  it('rejects an invalid token before the operation runs', async () => {
    verification.error = new UnauthorizedException('consumed');

    const response = await request(app.getHttpServer())
      .post(`/api/v1/refunds/${REFUND_ID}/approve`)
      .set(headers)
      .send({ reason: 'duplicate bill' });

    expect(response.status).toBe(401);
    expect(approveRefund).not.toHaveBeenCalled();
  });

  it('binds the verification to the exact action, actor and session', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/refunds/${REFUND_ID}/approve`)
      .set(headers)
      .send({ reason: 'duplicate bill' });

    expect(response.status).toBe(200);
    expect(verification.calls).toEqual([
      { token: 'su_token', action: 'REFUND_APPROVE', actorId: ACTOR_ID, sessionId: 'session-1' },
    ]);
    expect(approveRefund).toHaveBeenCalledTimes(1);
  });

  it('maps a principal or action mismatch to 403 and does not execute', async () => {
    verification.error = new ForbiddenException('mismatch');

    const response = await request(app.getHttpServer())
      .post(`/api/v1/refunds/${REFUND_ID}/reject`)
      .set(headers)
      .send({ reason: 'duplicate bill' });

    expect(response.status).toBe(403);
    expect(rejectRefund).not.toHaveBeenCalled();
    expect(verification.calls[0].action).toBe('REFUND_REJECT');
  });

  it('fails closed when S1 is unavailable', async () => {
    verification.error = new ServiceUnavailableException('S1 down');

    const response = await request(app.getHttpServer())
      .post(`/api/v1/refunds/${REFUND_ID}/approve`)
      .set(headers)
      .send({ reason: 'duplicate bill' });

    expect(response.status).toBe(503);
    expect(approveRefund).not.toHaveBeenCalled();
  });

  it('does not let one consumed token authorize a second operation', async () => {
    const first = await request(app.getHttpServer())
      .post(`/api/v1/refunds/${REFUND_ID}/approve`)
      .set(headers)
      .send({ reason: 'duplicate bill' });
    expect(first.status).toBe(200);

    verification.error = new UnauthorizedException('consumed');
    const second = await request(app.getHttpServer())
      .post(`/api/v1/refunds/${REFUND_ID}/approve`)
      .set(headers)
      .send({ reason: 'duplicate bill' });

    expect(second.status).toBe(401);
    expect(approveRefund).toHaveBeenCalledTimes(1);
  });

  it('leaves operations without a step-up requirement unaffected', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/payments');

    expect(response.status).toBe(200);
    expect(searchPayments).toHaveBeenCalledTimes(1);
    expect(verification.calls).toEqual([]);
  });
});
