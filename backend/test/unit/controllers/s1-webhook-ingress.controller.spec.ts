import { jest } from '@jest/globals';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { json, urlencoded } from 'express';
import { createHmac } from 'node:crypto';
import { configureApp } from '@paylink/platform';
import { WebhookIngressController } from '../../../apps/s1-access-security/src/webhook-ingress/webhook-ingress.controller';
import { WebhookIngressService } from '../../../apps/s1-access-security/src/webhook-ingress/webhook-ingress.service';
import { SignatureVerifier } from '../../../apps/s1-access-security/src/webhook-ingress/signature-verifier.service';
import { BillerIntakePort } from '../../../apps/s1-access-security/src/webhook-ingress/ports/biller-intake.port';
import { BillerKeyProvider } from '../../../apps/s1-access-security/src/webhook-ingress/ports/biller-key-provider.port';

const event = {
  eventId: 'evt-1',
  paymentRef: 'PL-1',
  status: 'SUCCESS',
  billerReference: 'B-1',
  amountEgp: '100.00',
  occurredAt: '2026-12-11T08:00:00.000Z',
};

const rawBody = JSON.stringify(event);
const timestamp = String(Math.floor(Date.now() / 1000));
const nonce = 'n-1';
const sign = (secret: string, body = rawBody) =>
  createHmac('sha256', secret).update(`${timestamp}.${nonce}.${body}`).digest('hex');

describe('F3 - WebhookIngressController', () => {
  let app: import('@nestjs/common').INestApplication;
  let intake: { intake: jest.Mock };
  let keys: { webhookSecret: jest.Mock };

  beforeAll(async () => {
    intake = { intake: jest.fn(async () => ({ duplicate: false })) };
    keys = { webhookSecret: jest.fn(async () => 's3cret') };

    const moduleRef = await Test.createTestingModule({
      controllers: [WebhookIngressController],
      providers: [
        WebhookIngressService,
        SignatureVerifier,
        { provide: BillerIntakePort, useValue: intake },
        { provide: BillerKeyProvider, useValue: keys },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    app.use(
      json({
        verify: (req: { rawBody?: Buffer }, _res, buf) => {
          req.rawBody = Buffer.from(buf);
        },
      }),
    );
    app.use(
      urlencoded({
        extended: true,
        verify: (req: { rawBody?: Buffer }, _res, buf) => {
          req.rawBody = Buffer.from(buf);
        },
      }),
    );
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    intake.intake.mockClear();
    keys.webhookSecret.mockClear();
  });

  it('POST /webhooks/topupnet accepts a valid signed callback', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/webhooks/topupnet')
      .set('content-type', 'application/json')
      .set('x-topupnet-signature', sign('s3cret'))
      .set('x-topupnet-nonce', nonce)
      .set('x-topupnet-timestamp', timestamp)
      .send(rawBody);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ accepted: true, eventId: 'evt-1', duplicate: false });
    expect(keys.webhookSecret).toHaveBeenCalledWith('topupnet');
    expect(intake.intake).toHaveBeenCalledWith(
      'topupnet',
      expect.objectContaining({
        eventId: 'evt-1',
        paymentRef: 'PL-1',
        nonce,
        status: 'SUCCESS',
        billerReference: 'B-1',
        amountEgp: '100.00',
      }),
    );
  });

  it('POST /webhooks/topupnet rejects an invalid signature', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/webhooks/topupnet')
      .set('content-type', 'application/json')
      .set('x-topupnet-signature', sign('wrong-secret'))
      .set('x-topupnet-nonce', nonce)
      .set('x-topupnet-timestamp', timestamp)
      .send(rawBody);

    expect(res.status).toBe(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 401 });
    expect(intake.intake).not.toHaveBeenCalled();
  });

  it('POST /webhooks/topupnet rejects malformed payload before intake', async () => {
    const badBody = JSON.stringify({ ...event, amountEgp: '10' });
    const badSig = sign('s3cret', badBody);

    const res = await request(app.getHttpServer())
      .post('/api/v1/webhooks/topupnet')
      .set('content-type', 'application/json')
      .set('x-topupnet-signature', badSig)
      .set('x-topupnet-nonce', nonce)
      .set('x-topupnet-timestamp', timestamp)
      .send(badBody);

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(intake.intake).not.toHaveBeenCalled();
  });
});
