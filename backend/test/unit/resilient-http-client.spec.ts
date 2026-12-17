import { jest } from '@jest/globals';
import {
  CircuitOpenError,
  ResilientHttpClient,
} from '../../platform/src/http/resilient-http-client';

const ok = (): Response => ({ status: 200 }) as Response;
const serverError = (): Response => ({ status: 503 }) as Response;

function client(fetchImpl: typeof fetch, extra: Record<string, unknown> = {}) {
  return new ResilientHttpClient({
    fetch: fetchImpl,
    retries: 2,
    baseDelayMs: 1,
    sleep: async () => {},
    failureThreshold: 2,
    cooldownMs: 1000,
    ...extra,
  });
}

describe('ResilientHttpClient', () => {
  it('retries transport errors and returns the first success', async () => {
    const fetchImpl = jest
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce(ok());

    await expect(client(fetchImpl).request('http://svc/a')).resolves.toEqual({ status: 200 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('retries 5xx up to the retry budget', async () => {
    const fetchImpl = jest.fn<typeof fetch>().mockResolvedValue(serverError());
    await expect(client(fetchImpl).request('http://svc/a')).resolves.toEqual({ status: 503 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('aborts a request that exceeds the timeout', async () => {
    const fetchImpl = jest.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted', 'AbortError')),
          );
        }),
    );
    const http = new ResilientHttpClient({ fetch: fetchImpl, retries: 0, timeoutMs: 5 });

    await expect(http.request('http://svc/slow')).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('never retries a 4xx', async () => {
    const fetchImpl = jest.fn<typeof fetch>().mockResolvedValue({ status: 404 } as Response);
    await expect(client(fetchImpl).request('http://svc/a')).resolves.toEqual({ status: 404 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('opens the circuit after repeated failures and recovers after the cooldown', async () => {
    let time = 0;
    const fetchImpl = jest.fn<typeof fetch>().mockResolvedValue(serverError());
    const http = client(fetchImpl, {
      retries: 0,
      now: () => time,
    });

    await http.request('http://svc/a');
    await http.request('http://svc/a');
    await expect(http.request('http://svc/a')).rejects.toBeInstanceOf(CircuitOpenError);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    time = 1000;
    await expect(http.request('http://svc/a')).resolves.toEqual({ status: 503 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});
