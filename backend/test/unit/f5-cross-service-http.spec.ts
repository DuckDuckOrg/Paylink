import { createServer } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { HttpManualBlockAdapter } from '../../apps/s3-payment-orchestration/src/payments/adapters/http-manual-block.adapter';
import { HttpVelocityBlockAdapter } from '../../apps/s3-payment-orchestration/src/payments/adapters/http-velocity-block.adapter';
import { HttpRefundResumeAdapter } from '../../apps/s3-payment-orchestration/src/payments/adapters/http-refund-resume.adapter';

interface CapturedRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

/**
 * F5 acceptance: S3's HTTP adapters call fake S4 and S2 servers over a real
 * socket with the production ResilientHttpClient.
 */
describe('F5 - cross-service HTTP adapters against a fake server', () => {
  let server: Server;
  let baseUrl: string;
  const requests: CapturedRequest[] = [];

  beforeAll(async () => {
    server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      requests.push({
        method: request.method ?? '',
        url: request.url ?? '',
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });

      const url = new URL(request.url ?? '/', 'http://fake');
      response.setHeader('content-type', 'application/json');

      if (
        url.pathname.startsWith('/api/v1/internal/accounts/') &&
        url.pathname.endsWith('/block-status')
      ) {
        response.end(JSON.stringify({ blocked: true }));
        return;
      }
      if (url.pathname === '/api/v1/internal/fraud/velocity-checks') {
        response.end(JSON.stringify({ allowed: false }));
        return;
      }
      if (
        url.pathname.startsWith('/api/v1/internal/refunds/') &&
        url.pathname.endsWith('/credit')
      ) {
        response.end(JSON.stringify({ ledgerTransactionId: 'lt-1' }));
        return;
      }
      response.statusCode = 404;
      response.end(JSON.stringify({ message: 'not found' }));
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  const config = {
    get: (key: string) => (key === 'serviceUrls' ? { s2: baseUrl, s4: baseUrl } : undefined),
  } as unknown as ConfigService;

  const http = () => new ResilientHttpClient({ retries: 0 });

  beforeEach(() => {
    requests.length = 0;
  });

  it('S3 -> S4 velocity check uses the internal HTTP contract', async () => {
    const adapter = new HttpVelocityBlockAdapter(config, http());
    const agentId = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';
    const attemptId = 'attempt-1';

    await expect(adapter.isBlocked('AGENT', agentId, attemptId)).resolves.toBe(true);

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('POST');
    expect(requests[0].url).toBe('/api/v1/internal/fraud/velocity-checks');
    expect(JSON.parse(requests[0].body)).toEqual({
      subjectType: 'AGENT',
      subjectId: agentId,
      attemptId,
    });
  });

  it('S3 -> S4 -> S2 runs both checks in one payment flow', async () => {
    const velocity = new HttpVelocityBlockAdapter(config, http());
    const manual = new HttpManualBlockAdapter(config, http());

    await expect(velocity.isBlocked('CUSTOMER', 'customer-1', 'attempt-1')).resolves.toBe(true);
    await expect(manual.isBlocked('CUSTOMER', 'customer-1')).resolves.toBe(true);

    expect(requests.map((request) => request.url)).toEqual([
      '/api/v1/internal/fraud/velocity-checks',
      '/api/v1/internal/accounts/customer-1/block-status?subjectType=CUSTOMER',
    ]);
  });

  it('S3 -> S2 manual block check uses the internal HTTP contract', async () => {
    const adapter = new HttpManualBlockAdapter(config, http());
    const customerId = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';

    await expect(adapter.isBlocked('CUSTOMER', customerId)).resolves.toBe(true);

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('GET');
    expect(requests[0].url).toBe(
      `/api/v1/internal/accounts/${customerId}/block-status?subjectType=CUSTOMER`,
    );
  });

  it('S3 -> S2 refund resume sends the refund id as the idempotency key', async () => {
    const adapter = new HttpRefundResumeAdapter(config, http());
    const refundRequestId = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';

    await expect(
      adapter.credit({ refundRequestId, paymentRef: 'PL-2026-000123', attempts: 1 }),
    ).resolves.toEqual({ ledgerTransactionId: 'lt-1' });

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('POST');
    expect(requests[0].url).toBe(`/api/v1/internal/refunds/${refundRequestId}/credit`);
    expect(requests[0].headers['idempotency-key']).toBe(refundRequestId);
    expect(JSON.parse(requests[0].body)).toEqual({ paymentRef: 'PL-2026-000123' });
  });
});
