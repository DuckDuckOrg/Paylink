import { jest } from '@jest/globals';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { configureApp } from '@paylink/platform';
import { GatewayController } from '../../../apps/s1-access-security/src/gateway/gateway.controller';
import { GatewayService } from '../../../apps/s1-access-security/src/gateway/gateway.service';

describe('F3 - GatewayController', () => {
  let app: import('@nestjs/common').INestApplication;
  let gateway: { forward: jest.Mock };

  beforeAll(async () => {
    gateway = { forward: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: [GatewayController],
      providers: [{ provide: GatewayService, useValue: gateway }],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    gateway.forward.mockReset();
  });

  it('forwards request and relays upstream response', async () => {
    gateway.forward.mockResolvedValue({
      status: 201,
      headers: { 'content-type': 'application/json', 'x-upstream': 's3' },
      body: '{"ok":true}',
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('authorization', 'Bearer t')
      .send({ amountEgp: '10.00' });

    expect(res.status).toBe(201);
    expect(res.headers['x-upstream']).toBe('s3');
    expect(res.text).toBe('{"ok":true}');
    expect(gateway.forward).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: '/api/v1/payments',
        body: { amountEgp: '10.00' },
      }),
    );
    const forwarded = gateway.forward.mock.calls[0][0] as { headers: Record<string, unknown> };
    expect(forwarded.headers.authorization).toBe('Bearer t');
  });

  it('relays upstream problem responses unchanged', async () => {
    const problem = JSON.stringify({ type: 'about:blank', status: 502, title: 'Bad Gateway' });
    gateway.forward.mockResolvedValue({
      status: 502,
      headers: { 'content-type': 'application/problem+json' },
      body: problem,
    });

    const res = await request(app.getHttpServer()).get('/api/v1/unknown/path');

    expect(res.status).toBe(502);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 502, title: 'Bad Gateway' });
    expect(gateway.forward).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'GET', url: '/api/v1/unknown/path' }),
    );
  });
});
