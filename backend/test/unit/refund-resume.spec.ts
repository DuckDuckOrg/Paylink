import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { HttpRefundResumeAdapter } from '../../apps/s3-payment-orchestration/src/payments/adapters/http-refund-resume.adapter';

const config = {
  get: (key: string) => (key === 'serviceUrls' ? { s2: 'http://s2:3000' } : undefined),
} as unknown as ConfigService;

describe('S3-REF-02 - refund credit call to S2', () => {
  it('posts the refund request id as the ledger idempotency key', async () => {
    let called: { url: string; init?: RequestInit } | undefined;
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      called = { url: String(url), init };
      return new Response(JSON.stringify({ ledgerTransactionId: 'ledger-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const adapter = new HttpRefundResumeAdapter(
      config,
      new ResilientHttpClient({ fetch: fetchImpl, retries: 0 }),
    );

    const credit = await adapter.credit({
      refundRequestId: 'refund-1',
      paymentRef: 'PL-1',
      attempts: 0,
    });

    expect(called?.url).toBe('http://s2:3000/api/v1/internal/refunds/refund-1/credit');
    expect(called?.init?.method).toBe('POST');
    expect((called?.init?.headers as Record<string, string>)['idempotency-key']).toBe('refund-1');
    expect((called?.init?.headers as Record<string, string>)['content-type']).toBe(
      'application/json',
    );
    expect(called?.init?.body).toBe(JSON.stringify({ paymentRef: 'PL-1' }));
    expect(credit).toEqual({ ledgerTransactionId: 'ledger-1' });
  });

  it('fails closed when S2 has no configured address', async () => {
    const empty = { get: () => ({}) } as unknown as ConfigService;
    const adapter = new HttpRefundResumeAdapter(
      empty,
      new ResilientHttpClient({ fetch: fetch as typeof fetch, retries: 0 }),
    );

    await expect(
      adapter.credit({ refundRequestId: 'refund-1', paymentRef: 'PL-1', attempts: 0 }),
    ).rejects.toThrow('S2_URL is not configured');
  });

  it('fails the attempt when S2 rejects the credit', async () => {
    const fetchImpl = (async () => new Response('nope', { status: 409 })) as typeof fetch;
    const adapter = new HttpRefundResumeAdapter(
      config,
      new ResilientHttpClient({ fetch: fetchImpl, retries: 0 }),
    );

    await expect(
      adapter.credit({ refundRequestId: 'refund-1', paymentRef: 'PL-1', attempts: 0 }),
    ).rejects.toThrow('HTTP 409');
  });
});
