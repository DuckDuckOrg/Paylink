import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { configureApp } from '@paylink/platform';
import request from 'supertest';
import { AppModule } from '../../apps/s1-access-security/src/app.module';
import { GatewayService } from '../../apps/s1-access-security/src/gateway/gateway.service';
import type { AuthPrincipal } from '../../apps/s1-access-security/src/auth-rbac/domain/auth-principal';
import { SessionVerifier } from '../../apps/s1-access-security/src/auth-rbac/ports/session-verifier.port';

const PRINCIPALS: Record<string, AuthPrincipal> = {
  customer: { actorId: 'c-1', actorType: 'CUSTOMER', role: null, sessionId: 's-c' },
  agent: { actorId: 'a-1', actorType: 'AGENT', role: null, sessionId: 's-a' },
  support: { actorId: 'u-1', actorType: 'STAFF', role: 'SUPPORT', sessionId: 's-s' },
  auditor: { actorId: 'u-2', actorType: 'STAFF', role: 'AUDITOR', sessionId: 's-au' },
  admin: { actorId: 'u-3', actorType: 'STAFF', role: 'ADMIN', sessionId: 's-ad' },
  system: { actorId: 'sys-1', actorType: 'SYSTEM', role: 'SYSTEM', sessionId: 's-sys' },
};

class FakeSessions extends SessionVerifier {
  readonly seen: string[] = [];

  async verify(token: string): Promise<AuthPrincipal | null> {
    this.seen.push(token);
    return PRINCIPALS[token] ?? null;
  }
}

const bearer = (token: string) => `Bearer ${token}`;

describe('F2 - S1-RBAC-01 unauthenticated HTTP is 401 problem+json', () => {
  let app: INestApplication;
  const sessions = new FakeSessions();

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SessionVerifier)
      .useValue(sessions)
      .overrideProvider(GatewayService)
      .useValue({ forward: async () => ({ status: 200, headers: {}, body: '{}' }) })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    sessions.seen.length = 0;
  });

  it('rejects a business route without a token', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/payments')
      .set('x-actor-role', 'ADMIN');

    expect(response.status).toBe(401);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body).toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
      instance: '/api/v1/payments',
    });
    expect(sessions.seen).toEqual([]);
  });

  it('rejects a malformed authorization header', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/payments')
      .set('authorization', 'Basic abc');

    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('rejects an expired or revoked session', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/payments')
      .set('authorization', bearer('expired'));

    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHENTICATED');
    expect(sessions.seen).toEqual(['expired']);
  });

  it('returns 403 for a documented route the role may not use', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/payments')
      .set('authorization', bearer('auditor'));

    expect(response.status).toBe(403);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body.code).toBe('FORBIDDEN');
  });

  it('ignores spoofed actor headers', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/fee-rules')
      .set('authorization', bearer('customer'))
      .set('x-actor-role', 'ADMIN')
      .set('x-actor-type', 'STAFF')
      .set('x-actor-id', 'u-3')
      .send({});

    expect(response.status).toBe(403);
    expect(response.body.code).toBe('FORBIDDEN');
  });

  it('denies an authenticated caller on an undocumented route', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/internal/nothing')
      .set('authorization', bearer('admin'));

    expect(response.status).toBe(403);
    expect(response.body.code).toBe('FORBIDDEN');
  });

  it('serves /auth/me to an allowed role behind the guard', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('authorization', bearer('customer'));

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      actorId: 'c-1',
      actorType: 'CUSTOMER',
      role: null,
      accountStatus: 'ACTIVE',
      sessionId: 's-c',
    });
  });

  it('rejects /auth/me without a token as 401 problem+json', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/auth/me');

    expect(response.status).toBe(401);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('rejects /auth/me for a principal the policy never grants as 403 problem+json', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('authorization', bearer('system'));

    expect(response.status).toBe(403);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body.code).toBe('FORBIDDEN');
  });

  it('lets an allowed staff role through to the gateway', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/admin/fee-rules')
      .set('authorization', bearer('admin'))
      .send({});

    expect(response.status).not.toBe(401);
    expect(response.status).not.toBe(403);
  });

  it('keeps the health probe public', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(sessions.seen).toEqual([]);
  });

  it('keeps login public and validates its body instead of demanding a token', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/auth/login').send({});

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(sessions.seen).toEqual([]);
  });

  it('keeps OTP verification public and validates its body instead of demanding a token', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/auth/otp/verify').send({});

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(sessions.seen).toEqual([]);
  });

  it('keeps refresh public; the body token is the credential', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/auth/token/refresh').send({});

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(sessions.seen).toEqual([]);
  });

  it('keeps registration public', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/customers').send({});

    // S2 owns the handler and is not running; the guard still admitted the call.
    expect(response.status).not.toBe(401);
    expect(sessions.seen).toEqual([]);
  });

  it('keeps the TopUpNet webhook on its HMAC credential, not a bearer token', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/webhooks/topupnet').send({});

    // DTO validation runs because the guard admitted the HMAC-authenticated route.
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(sessions.seen).toEqual([]);
  });
});
