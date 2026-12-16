import { jest } from '@jest/globals';
import request from 'supertest';
import { AppModule } from '../../../apps/s1-access-security/src/app.module';
import { PrismaService } from '../../../apps/s1-access-security/src/database/prisma.service';
import { AuthRbacService } from '../../../apps/s1-access-security/src/auth-rbac/auth-rbac.service';
import { SessionVerifier } from '../../../apps/s1-access-security/src/auth-rbac/ports/session-verifier.port';
import { buildServiceHarness } from '../../harness';
import type { AuthPrincipal } from '../../../apps/s1-access-security/src/auth-rbac/domain/auth-principal';

const principal: AuthPrincipal = {
  actorId: 'c-1',
  actorType: 'CUSTOMER',
  role: null,
  sessionId: 's-c',
};

describe('F3 - AuthRbacController', () => {
  let app: import('@nestjs/common').INestApplication;
  let svc: Record<string, jest.Mock>;
  let sessions: { verify: jest.Mock };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    svc = {
      login: jest.fn(async () => ({ otpChallengeId: 'otp-1' })),
      verifyOtp: jest.fn(async () => ({ accessToken: 'a', refreshToken: 'r' })),
      refreshToken: jest.fn(async () => ({ accessToken: 'a2', refreshToken: 'r2' })),
      logout: jest.fn(async () => undefined),
      stepUpChallenge: jest.fn(async () => ({ otpChallengeId: 'otp-2' })),
      stepUp: jest.fn(async () => ({ stepUpToken: 'st-1' })),
      me: jest.fn((p: AuthPrincipal) => ({
        actorId: p.actorId,
        actorType: p.actorType,
        role: p.role,
        accountStatus: 'ACTIVE',
        sessionId: p.sessionId,
      })),
    };
    sessions = { verify: jest.fn(async (token: string) => (token === 'good' ? principal : null)) };

    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [
        { token: AuthRbacService, value: svc },
        { token: SessionVerifier, value: sessions },
      ],
    });
    app = built.app;
  });
  afterAll(async () => {
    await app.close();
  });

  it('POST /auth/login returns 202 with challenge', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'agent01', password: 'password1' });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ otpChallengeId: 'otp-1' });
  });
  it('POST /auth/login rejects invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'a', password: 'short' });
    expect(res.status).toBe(400);
  });

  it('POST /auth/otp/verify returns 200 with tokens', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/otp/verify')
      .send({ challengeId: '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11', otp: '123456' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ accessToken: 'a', refreshToken: 'r' });
  });
  it('POST /auth/otp/verify rejects invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/otp/verify')
      .send({ challengeId: 'bad', otp: '1' });
    expect(res.status).toBe(400);
  });

  it('POST /auth/token/refresh returns 200 with tokens', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/token/refresh')
      .send({ refreshToken: 'refresh-token-value' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ accessToken: 'a2', refreshToken: 'r2' });
  });
  it('POST /auth/token/refresh rejects invalid body', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/token/refresh').send({});
    expect(res.status).toBe(400);
  });

  it('POST /auth/logout returns 204 for authenticated caller', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('authorization', 'Bearer good');
    expect(res.status).toBe(204);
    expect(svc.logout).toHaveBeenCalled();
  });
  it('POST /auth/logout rejects missing token with 401', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/logout');
    expect(res.status).toBe(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });

  it('POST /auth/step-up/challenge returns 202', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/step-up/challenge')
      .set('authorization', 'Bearer good')
      .send({ action: 'ACCOUNT_BLOCK' });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ otpChallengeId: 'otp-2' });
  });
  it('POST /auth/step-up/challenge rejects unauthenticated caller', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/step-up/challenge')
      .send({ action: 'ACCOUNT_BLOCK' });
    expect(res.status).toBe(401);
  });

  it('POST /auth/step-up returns 200', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/step-up')
      .set('authorization', 'Bearer good')
      .send({ action: 'ACCOUNT_BLOCK', otp: '123456' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ stepUpToken: 'st-1' });
  });
  it('POST /auth/step-up rejects invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/step-up')
      .set('authorization', 'Bearer good')
      .send({ challengeId: 'bad' });
    expect(res.status).toBe(400);
  });

  it('GET /auth/me returns principal', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('authorization', 'Bearer good');
    expect(res.status).toBe(200);
    expect(res.body.actorId).toBe('c-1');
  });
  it('GET /auth/me rejects unauthenticated caller', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
  });
});
