import { jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BadGatewayException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService, ResilientHttpClient, configureApp } from '@paylink/platform';
import request from 'supertest';
import { AppModule } from '../../apps/s1-access-security/src/app.module';
import { GatewayController } from '../../apps/s1-access-security/src/gateway/gateway.controller';
import { GatewayService } from '../../apps/s1-access-security/src/gateway/gateway.service';
import {
  requiresStepUp,
  serviceForPath,
} from '../../apps/s1-access-security/src/gateway/route-table';

const openApi = readFileSync(
  join(fileURLToPath(new URL('.', import.meta.url)), '../../../docs/api/openapi.yaml'),
  'utf8',
);

function documentedRoutes(): Array<{ path: string; service: string }> {
  const routes: Array<{ path: string; service: string }> = [];
  let path: string | undefined;

  for (const line of openApi.split('\n')) {
    const pathMatch = line.match(/^ {2}(\/\S*):\s*$/);
    if (pathMatch) {
      path = pathMatch[1];
      continue;
    }
    const serviceMatch = line.match(/^ {6}x-service: (\S+)\s*$/);
    if (serviceMatch && path) {
      routes.push({ path, service: serviceMatch[1] });
    }
  }

  return routes;
}

function documentedStepUpRoutes(): Array<{ method: string; path: string; stepUp: boolean }> {
  const routes: Array<{ method: string; path: string; stepUp: boolean }> = [];
  let path: string | undefined;

  for (const line of openApi.split('\n')) {
    const pathMatch = line.match(/^ {2}(\/\S*):\s*$/);
    if (pathMatch) {
      path = pathMatch[1];
      continue;
    }
    const methodMatch = line.match(/^ {4}(get|post|put|patch|delete):\s*$/);
    if (methodMatch && path) {
      routes.push({ method: methodMatch[1].toUpperCase(), path, stepUp: false });
      continue;
    }
    if (line.includes('#/components/parameters/StepUpToken') && routes.length > 0) {
      routes[routes.length - 1].stepUp = true;
    }
  }

  return routes;
}

const serviceUrls = {
  s1: 'http://s1:3000',
  s2: 'http://s2:3000',
  s3: 'http://s3:3000',
  s4: 'http://s4:3000',
  s5: 'http://s5:3000',
  s6: 'http://s6:3000',
  s7: 'http://s7:3000',
};

const configFor = (urls: Record<string, string> = serviceUrls) =>
  ({
    get: (key: string) => (key === 'serviceUrls' ? urls : undefined),
  }) as unknown as ConfigService;

const config = configFor();

const productionConfig = (urls: Record<string, string>) =>
  ({
    get: (key: string) =>
      key === 'nodeEnv' ? 'production' : key === 'serviceUrls' ? urls : undefined,
  }) as unknown as ConfigService;

describe('S3-REF-01 - API gateway routes to the owning service', () => {
  it('matches every documented route to its OpenAPI owner', () => {
    const mismatches = documentedRoutes().filter(
      (route) => serviceForPath(route.path) !== route.service,
    );

    expect(mismatches).toEqual([]);
  });

  it('forwards a refund request to S3 with body and idempotency key', async () => {
    let called: { url: string; init?: RequestInit } | undefined;
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      called = { url: String(url), init };
      return new Response(JSON.stringify({ status: 'REQUESTED' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const gateway = new GatewayService(
      config,
      new ResilientHttpClient({ fetch: fetchImpl, retries: 0 }),
    );

    const result = await gateway.forward({
      method: 'POST',
      url: '/api/v1/payments/PL-1/refunds',
      headers: { authorization: 'Bearer t', 'idempotency-key': 'key-1' },
      body: { reason: 'duplicate bill' },
    });

    expect(called?.url).toBe('http://s3:3000/api/v1/payments/PL-1/refunds');
    expect(called?.init?.method).toBe('POST');
    expect(called?.init?.body).toBe(JSON.stringify({ reason: 'duplicate bill' }));
    expect((called?.init?.headers as Record<string, string>)['idempotency-key']).toBe('key-1');
    expect(result.status).toBe(201);
    expect(result.body).toBe(JSON.stringify({ status: 'REQUESTED' }));
  });

  it('refuses a path no service owns', async () => {
    const gateway = new GatewayService(
      config,
      new ResilientHttpClient({ fetch: fetch as typeof fetch, retries: 0 }),
    );

    await expect(
      gateway.forward({ method: 'GET', url: '/api/v1/internal/nothing', headers: {} }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('always sends refund paths to S3, the only refund owner', async () => {
    const called: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      called.push(String(url));
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const gateway = new GatewayService(
      config,
      new ResilientHttpClient({ fetch: fetchImpl, retries: 0 }),
    );

    await gateway.forward({ method: 'POST', url: '/api/v1/payments/PL-1/refunds', headers: {} });
    await gateway.forward({ method: 'GET', url: '/api/v1/payments/PL-1', headers: {} });
    await gateway.forward({ method: 'POST', url: '/api/v1/refunds/r-1/approve', headers: {} });

    expect(called).toEqual([
      'http://s3:3000/api/v1/payments/PL-1/refunds',
      'http://s3:3000/api/v1/payments/PL-1',
      'http://s3:3000/api/v1/refunds/r-1/approve',
    ]);
  });

  it('keeps the query string and forwards only allow-listed headers', async () => {
    let called: { url: string; init?: RequestInit } | undefined;
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      called = { url: String(url), init };
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const gateway = new GatewayService(
      config,
      new ResilientHttpClient({ fetch: fetchImpl, retries: 0 }),
    );

    await gateway.forward({
      method: 'GET',
      url: '/api/v1/payments?cursor=abc&limit=5',
      headers: {
        authorization: 'Bearer t',
        'x-step-up-token': 'step',
        'x-custom': 'drop-me',
        'x-actor-id': 'spoofed',
      },
    });

    expect(called?.url).toBe('http://s3:3000/api/v1/payments?cursor=abc&limit=5');
    expect((called?.init?.headers as Record<string, string>)['authorization']).toBe('Bearer t');
    expect((called?.init?.headers as Record<string, string>)['x-step-up-token']).toBeUndefined();
    expect((called?.init?.headers as Record<string, string>)['x-actor-id']).toBeUndefined();
    expect((called?.init?.headers as Record<string, string>)['x-request-id']).toEqual(
      expect.any(String),
    );
  });

  it('forwards a step-up token only to operations that declare step-up', async () => {
    let called: RequestInit | undefined;
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      called = init;
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const gateway = new GatewayService(
      config,
      new ResilientHttpClient({ fetch: fetchImpl, retries: 0 }),
    );

    await gateway.forward({
      method: 'POST',
      url: '/api/v1/refunds/r-1/approve',
      headers: { 'x-step-up-token': 'step' },
    });

    expect((called?.headers as Record<string, string>)['x-step-up-token']).toBe('step');
  });

  it('refuses development downstream defaults in production', () => {
    expect(
      () =>
        new GatewayService(
          productionConfig({ ...serviceUrls, s3: 'http://localhost:3002' }),
          new ResilientHttpClient({ fetch: fetch as typeof fetch, retries: 0 }),
        ),
    ).toThrow('S3_URL must be configured for production');
  });

  it('accepts explicit production downstream URLs', () => {
    const urls = Object.fromEntries(
      Object.entries(serviceUrls).map(([id, url]) => [id, url.replace('http://', 'https://')]),
    );

    expect(
      () =>
        new GatewayService(
          productionConfig(urls),
          new ResilientHttpClient({ fetch: fetch as typeof fetch, retries: 0 }),
        ),
    ).not.toThrow();
  });

  it('never routes internal paths through the public gateway', async () => {
    const gateway = new GatewayService(
      config,
      new ResilientHttpClient({ fetch: fetch as typeof fetch, retries: 0 }),
    );

    await expect(
      gateway.forward({
        method: 'POST',
        url: '/api/v1/internal/auth/step-up/verify',
        headers: {},
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('propagates client abort to the downstream request', async () => {
    let called: RequestInit | undefined;
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      called = init;
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const gateway = new GatewayService(
      config,
      new ResilientHttpClient({ fetch: fetchImpl, retries: 0 }),
    );
    const abort = new AbortController();
    abort.abort();

    await gateway.forward({
      method: 'POST',
      url: '/api/v1/payments/PL-1/refunds',
      headers: {},
      signal: abort.signal,
    });

    expect((called?.signal as AbortSignal).aborted).toBe(true);
  });

  it('matches the documented step-up operations', () => {
    const mismatches = documentedStepUpRoutes().filter(
      (route) => requiresStepUp(route.method, route.path) !== route.stepUp,
    );

    expect(mismatches).toEqual([]);
  });

  it('fails with 502 when the owner has no configured address', async () => {
    const gateway = new GatewayService(
      configFor({
        s1: 'http://s1:3000',
        s2: 'http://s2:3000',
        s3: 'http://s3:3000',
        s4: 'http://s4:3000',
        s5: '',
        s6: 'http://s6:3000',
        s7: 'http://s7:3000',
      }),
      new ResilientHttpClient({ fetch: fetch as typeof fetch, retries: 0 }),
    );

    await expect(
      gateway.forward({ method: 'GET', url: '/api/v1/billers', headers: {} }),
    ).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('maps an unreachable upstream to 502 instead of an internal error', async () => {
    const fetchImpl = (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;
    const gateway = new GatewayService(
      config,
      new ResilientHttpClient({ fetch: fetchImpl, retries: 0 }),
    );

    await expect(
      gateway.forward({ method: 'POST', url: '/api/v1/payments/PL-1/refunds', headers: {} }),
    ).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('relays an upstream error status and body unchanged', async () => {
    const problem = JSON.stringify({ type: 'about:blank', status: 409, title: 'Conflict' });
    const fetchImpl = (async () =>
      new Response(problem, {
        status: 409,
        headers: { 'content-type': 'application/problem+json' },
      })) as typeof fetch;
    const gateway = new GatewayService(
      config,
      new ResilientHttpClient({ fetch: fetchImpl, retries: 0 }),
    );

    const result = await gateway.forward({
      method: 'POST',
      url: '/api/v1/payments/PL-1/refunds',
      headers: {},
      body: { reason: 'duplicate' },
    });

    expect(result.status).toBe(409);
    expect(result.body).toBe(problem);
    expect(result.headers['content-type']).toBe('application/problem+json');
  });

  it('forwards the verified principal, never a client-supplied x-actor-id', async () => {
    const forward = jest.fn().mockResolvedValue({ status: 200, headers: {}, body: {} });
    const controller = new GatewayController({ forward } as unknown as GatewayService);
    const response = {
      status: jest.fn().mockReturnThis(),
      setHeader: jest.fn(),
      json: jest.fn(),
      send: jest.fn(),
      on: jest.fn(),
      off: jest.fn(),
    };

    await controller.proxy(
      {
        method: 'GET',
        originalUrl: '/api/v1/payments',
        headers: { 'x-actor-id': 'spoofed' },
        body: undefined,
        principal: {
          actorId: 'actor-1',
          actorType: 'STAFF',
          sessionId: 'session-1',
          role: 'SUPPORT',
        },
      } as never,
      response as never,
    );

    expect(forward).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: {
          actorId: 'actor-1',
          actorType: 'STAFF',
          sessionId: 'session-1',
          roles: ['SUPPORT'],
        },
      }),
    );
  });

  it('leaves S1-owned routes to their local controllers', async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    try {
      await request(app.getHttpServer()).get('/api/v1/health').expect(200);
      // The gateway would answer 404 for an s1-owned path; the local stub must win.
      const webhook = await request(app.getHttpServer()).post('/api/v1/webhooks/topupnet').send({});
      expect(webhook.status).not.toBe(404);
    } finally {
      await app.close();
    }
  });
});
