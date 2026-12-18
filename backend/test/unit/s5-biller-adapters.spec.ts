import { jest } from '@jest/globals';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ConfigService } from '@paylink/platform';
import { AquaCoAdapter } from '../../apps/s5-biller-integration/src/biller-integration/adapters/aqua-co-adapter.adapter';
import { ElectroCoAdapter } from '../../apps/s5-biller-integration/src/biller-integration/adapters/electro-co-adapter.adapter';
import { NetCoBatchAdapter } from '../../apps/s5-biller-integration/src/biller-integration/adapters/net-co-batch-adapter.adapter';
import { TopUpNetAdapter } from '../../apps/s5-biller-integration/src/biller-integration/adapters/top-up-net-adapter.adapter';
import { BillerAdapterFactory } from '../../apps/s5-biller-integration/src/biller-integration/biller-adapter-factory.service';
import { HttpBillerClient } from '../../apps/s5-biller-integration/src/biller-integration/ports/biller-http-client.port';
import { ResilienceGuard } from '../../apps/s5-biller-integration/src/biller-integration/resilience-guard.service';

describe('S5 biller adapters v1 over HTTP', () => {
  let server: Server;
  let baseUrl: string;
  let mode: 'ok' | 'refuse' | 'timeout' | 'fault' = 'ok';
  const v2Requests: Array<{ body: string; timestamp: string; signature: string }> = [];

  beforeAll(async () => {
    server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks).toString('utf8');
      const url = req.url ?? '/';

      if (mode === 'timeout') {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      if (url.startsWith('/electro/api/inquiries')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ amountEgp: '350.00', currency: 'EGP', dueDate: '2026-12-31' }));
        return;
      }
      if (url.startsWith('/electro/api/payments') && req.method === 'POST') {
        res.setHeader('content-type', 'application/json');
        if (mode === 'refuse') {
          res.statusCode = 422;
          res.end(JSON.stringify({ status: 'REFUSED', reason: 'INVALID_METER' }));
          return;
        }
        res.end(JSON.stringify({ status: 'SUCCESS', externalReference: 'ELC-REF-1' }));
        return;
      }
      if (url.startsWith('/electro/api/payments/') && req.method === 'GET') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ status: 'SUCCESS', externalReference: 'ELC-REF-1' }));
        return;
      }
      if (url.startsWith('/aqua/soap')) {
        res.setHeader('content-type', 'application/xml');
        if (body.includes('<InquiryRequest>')) {
          res.end(
            '<InquiryResponse><AmountEgp>120.50</AmountEgp><Currency>EGP</Currency></InquiryResponse>',
          );
          return;
        }
        if (body.includes('<PaymentRequest>')) {
          if (mode === 'fault') {
            res.statusCode = 422;
            res.end(
              '<Fault><FaultCode>AMOUNT_MISMATCH</FaultCode><FaultReason>Exact amount required</FaultReason></Fault>',
            );
            return;
          }
          res.end(
            '<PaymentResponse><Status>SUCCESS</Status><ExternalReference>AQUA-REF-1</ExternalReference></PaymentResponse>',
          );
          return;
        }
        if (body.includes('<StatusRequest>')) {
          res.end(
            '<StatusResponse><Status>SUCCESS</Status><ExternalReference>AQUA-REF-1</ExternalReference></StatusResponse>',
          );
          return;
        }
      }
      if (url.startsWith('/topup/api/inquiries')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ amountEgp: '50.00', currency: 'EGP' }));
        return;
      }
      if (url.startsWith('/topup/api/topups') && req.method === 'POST') {
        res.setHeader('content-type', 'application/json');
        res.statusCode = 202;
        res.end(JSON.stringify({ status: 'ACCEPTED', externalReference: 'TUN-REF-1' }));
        return;
      }
      if (url.startsWith('/electro-v2/api/v2/')) {
        const timestamp = String(req.headers['x-electro-timestamp'] ?? '');
        const signature = String(req.headers['x-electro-signature'] ?? '');
        v2Requests.push({ body, timestamp, signature });
        const expected =
          'sha256=' +
          createHmac('sha256', 'v2-secret').update(`${timestamp}.${body}`).digest('hex');
        if (signature !== expected) {
          res.statusCode = 401;
          res.end();
          return;
        }
        res.setHeader('content-type', 'application/json');
        if (url.startsWith('/electro-v2/api/v2/inquiries')) {
          res.end(JSON.stringify({ amountPiasters: 35000 }));
          return;
        }
        if (url.startsWith('/electro-v2/api/v2/payments') && req.method === 'POST') {
          res.end(JSON.stringify({ result: 'CAPTURED', electroReference: 'ELC-V2-1' }));
          return;
        }
        if (url.startsWith('/electro-v2/api/v2/payments/') && req.method === 'GET') {
          res.end(JSON.stringify({ result: 'CAPTURED', electroReference: 'ELC-V2-1' }));
          return;
        }
      }
      res.statusCode = 404;
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });

  beforeEach(() => {
    mode = 'ok';
    v2Requests.length = 0;
  });

  const makeFactory = () => {
    const config = {
      get: (key: string) => {
        if (key === 'ELECTROCO_URL') return `${baseUrl}/electro`;
        if (key === 'AQUACO_URL') return `${baseUrl}/aqua`;
        if (key === 'TOPUPNET_URL') return `${baseUrl}/topup`;
        if (key === 'S1_PUBLIC_URL') return 'http://127.0.0.1:3000';
        return undefined;
      },
    } as unknown as ConfigService;

    const http = new HttpBillerClient();
    const electro = new ElectroCoAdapter(http, config);
    const aqua = new AquaCoAdapter(http, config);
    const topup = new TopUpNetAdapter(http, config);
    const batchRepo = {
      findOpen: jest.fn(async () => null),
      create: jest.fn(async (data: Record<string, unknown>) => ({
        batchId: 'batch-1',
        ...data,
      })),
    };
    const itemRepo = {
      create: jest.fn(async (data: Record<string, unknown>) => ({
        batchItemId: 'item-1',
        ...data,
      })),
    };
    const netco = new NetCoBatchAdapter(batchRepo as never, itemRepo as never);
    return {
      factory: new BillerAdapterFactory(electro, aqua, topup, netco),
      batchRepo,
      itemRepo,
    };
  };

  it('ElectroCoAdapter handles REST JSON inquiry, pay, refusal, timeout, and status', async () => {
    const { factory } = makeFactory();
    const adapter = factory.resolve('REST_JSON', 'electro-co');
    const ctx = { billerId: 'b-e', billerCode: 'ELECTROCO', serviceCode: 'ELEC', timeoutMs: 100 };

    await expect(adapter.inquire(ctx, [{ fieldName: 'meter', value: 'M-1' }])).resolves.toEqual({
      amountEgp: '350.00',
      currency: 'EGP',
    });

    await expect(
      adapter.pay(ctx, {
        paymentRef: 'PL-1',
        amountEgp: '350.00',
        fields: [{ fieldName: 'meter', value: 'M-1' }],
      }),
    ).resolves.toEqual({ outcome: 'SUCCESS', externalReference: 'ELC-REF-1' });

    mode = 'refuse';
    await expect(
      adapter.pay(ctx, {
        paymentRef: 'PL-2',
        amountEgp: '350.00',
        fields: [{ fieldName: 'meter', value: 'M-BAD' }],
      }),
    ).resolves.toEqual({ outcome: 'REFUSAL', reason: 'INVALID_METER' });

    mode = 'timeout';
    await expect(
      adapter.pay(ctx, {
        paymentRef: 'PL-3',
        amountEgp: '350.00',
        fields: [{ fieldName: 'meter', value: 'M-1' }],
      }),
    ).resolves.toMatchObject({ outcome: 'TIMEOUT' });
  });

  it('AquaCoAdapter handles SOAP XML inquiry, pay, and fault refusal', async () => {
    const { factory } = makeFactory();
    const adapter = factory.resolve('SOAP_XML', 'aqua-co');
    const ctx = { billerId: 'b-a', billerCode: 'AQUACO', serviceCode: 'WATER', timeoutMs: 500 };

    await expect(adapter.inquire(ctx, [{ fieldName: 'account', value: 'A-1' }])).resolves.toEqual({
      amountEgp: '120.50',
      currency: 'EGP',
    });

    await expect(
      adapter.pay(ctx, {
        paymentRef: 'PL-4',
        amountEgp: '120.50',
        fields: [{ fieldName: 'account', value: 'A-1' }],
      }),
    ).resolves.toEqual({ outcome: 'SUCCESS', externalReference: 'AQUA-REF-1' });

    mode = 'fault';
    await expect(
      adapter.pay(ctx, {
        paymentRef: 'PL-5',
        amountEgp: '121.00',
        fields: [{ fieldName: 'account', value: 'A-1' }],
      }),
    ).resolves.toEqual({ outcome: 'REFUSAL', reason: 'Exact amount required' });
  });

  it('TopUpNetAdapter handles async REST pay returning ACCEPTED', async () => {
    const { factory } = makeFactory();
    const adapter = factory.resolve('ASYNC_REST', 'top-up-net');
    const ctx = { billerId: 'b-t', billerCode: 'TOPUPNET', serviceCode: 'TOPUP', timeoutMs: 500 };

    await expect(
      adapter.pay(ctx, {
        paymentRef: 'PL-6',
        amountEgp: '50.00',
        fields: [{ fieldName: 'msisdn', value: '01001234567' }],
      }),
    ).resolves.toEqual({ outcome: 'ACCEPTED', externalReference: 'TUN-REF-1' });
  });

  it('NetCoBatchAdapter enqueues batch item and refuses live queryStatus', async () => {
    const { factory, itemRepo } = makeFactory();
    const adapter = factory.resolve('CSV_BATCH', 'net-co');
    const ctx = { billerId: 'b-n', billerCode: 'NETCO', serviceCode: 'NET', timeoutMs: 500 };

    const payRes = await adapter.pay(ctx, {
      paymentRef: 'PL-7',
      amountEgp: '250.00',
      fields: [{ fieldName: 'account', value: 'N-1' }],
    });
    expect(payRes.outcome).toBe('ENQUEUED');
    expect(itemRepo.create).toHaveBeenCalled();

    await expect(adapter.queryStatus(ctx, 'PL-7')).rejects.toThrow();
  });

  it('ElectroCo v2 (piasters + signed) is absorbed by the ElectroCo adapter alone', async () => {
    const config = {
      get: (key: string) => {
        if (key === 'ELECTROCO_URL') return `${baseUrl}/electro-v2`;
        if (key === 'ELECTROCO_API_VERSION') return 'v2';
        if (key === 'ELECTROCO_SIGNING_SECRET') return 'v2-secret';
        return undefined;
      },
    } as unknown as ConfigService;
    const adapter = new ElectroCoAdapter(new HttpBillerClient(), config);
    const ctx = { billerId: 'b-e', billerCode: 'ELECTROCO', serviceCode: 'ELEC', timeoutMs: 500 };

    await expect(adapter.inquire(ctx, [{ fieldName: 'meter', value: 'M-1' }])).resolves.toEqual({
      amountEgp: '350.00',
      currency: 'EGP',
    });
    await expect(
      adapter.pay(ctx, {
        paymentRef: 'PL-V2',
        amountEgp: '350.50',
        fields: [{ fieldName: 'meter', value: 'M-1' }],
      }),
    ).resolves.toEqual({ outcome: 'SUCCESS', externalReference: 'ELC-V2-1' });
    await expect(adapter.queryStatus(ctx, 'ELC-V2-1')).resolves.toEqual({
      outcome: 'SUCCESS',
      externalReference: 'ELC-V2-1',
    });

    // Canonical field names are translated and EGP becomes integer piasters
    // inside the adapter only.
    const inquiry = JSON.parse(v2Requests[0]!.body) as { billFields: unknown };
    expect(inquiry.billFields).toEqual([{ meter_no: 'M-1' }]);
    const pay = JSON.parse(v2Requests[1]!.body) as {
      amountPiasters: number;
      billFields: unknown;
    };
    expect(pay.amountPiasters).toBe(35050);
    expect(pay.billFields).toEqual([{ meter_no: 'M-1' }]);

    // Signature verification is constant-time and rejects tampered or short input.
    const [first] = v2Requests;
    expect(adapter.verifyV2Signature(first!.body, first!.timestamp, first!.signature)).toBe(true);
    expect(adapter.verifyV2Signature(`${first!.body} `, first!.timestamp, first!.signature)).toBe(
      false,
    );
    expect(adapter.verifyV2Signature(first!.body, first!.timestamp, 'sha256=abcd')).toBe(false);
  });

  it('ElectroCo v2 fails closed when the signing secret is missing', async () => {
    const config = {
      get: (key: string) => {
        if (key === 'ELECTROCO_URL') return `${baseUrl}/electro-v2`;
        if (key === 'ELECTROCO_API_VERSION') return 'v2';
        return undefined;
      },
    } as unknown as ConfigService;
    const adapter = new ElectroCoAdapter(new HttpBillerClient(), config);
    const ctx = { billerId: 'b-e', billerCode: 'ELECTROCO', serviceCode: 'ELEC', timeoutMs: 500 };

    await expect(
      adapter.inquire(ctx, [{ fieldName: 'meter', value: 'M-1' }]),
    ).rejects.toMatchObject({
      status: 503,
    });
    expect(v2Requests).toHaveLength(0);
  });

  it('ResilienceGuard isolates a failing biller without tripping other billers', async () => {
    const guard = new ResilienceGuard();
    for (let i = 0; i < 5; i += 1) {
      await expect(
        guard.execute('ELECTROCO', async () => {
          throw new Error('down');
        }),
      ).rejects.toThrow('down');
    }
    await expect(guard.execute('ELECTROCO', async () => 'ok')).rejects.toThrow(/circuit/i);
    await expect(guard.execute('AQUACO', async () => 'ok')).resolves.toBe('ok');
  });

  it('Hard Case 8 - an adapter key selects the integration without touching orchestration', () => {
    const electro = { name: 'electro' };
    const aqua = { name: 'aqua' };
    const topup = { name: 'topup' };
    const netco = { name: 'netco' };
    const factory = new BillerAdapterFactory(
      electro as never,
      aqua as never,
      topup as never,
      netco as never,
    );

    expect(factory.resolve('REST_JSON', 'ELECTROCO')).toBe(electro);
    expect(factory.resolve('SOAP_XML', 'AQUACO')).toBe(aqua);
    expect(factory.resolve('ASYNC_REST', 'TOPUPNET')).toBe(topup);
    expect(factory.resolve('CSV_BATCH', 'NETCO')).toBe(netco);
  });
});
