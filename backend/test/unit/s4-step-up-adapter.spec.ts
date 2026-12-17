import { jest } from '@jest/globals';
import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigService } from '@paylink/platform';
import { HttpStepUpVerificationAdapter } from '../../apps/s4-fraud-risk/src/step-up/http-step-up-verification.adapter';

const configFor = (serviceToken: string | undefined): ConfigService =>
  ({
    get: (key: string) =>
      key === 'serviceUrls'
        ? { s1: 'http://s1:3000' }
        : key === 'internalServiceToken'
          ? serviceToken
          : undefined,
  }) as unknown as ConfigService;

const input = { token: 'su_token', action: 'LIMIT_RULE_CREATE', actorId: 'a', sessionId: 's' };

describe('S4 to S1 step-up verification adapter', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('posts the bound principal to the internal S1 route with the service token', async () => {
    const fetchMock = jest.fn(async () => new Response('{}', { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new HttpStepUpVerificationAdapter(configFor('service-secret-123'));
    await adapter.verify(input);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://s1:3000/api/v1/internal/auth/step-up/verify');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-internal-service-token']).toBe(
      'service-secret-123',
    );
    expect(JSON.parse(String(init.body))).toEqual(input);
  });

  it('maps S1 401 to a coded 401 STEP_UP_REQUIRED and S1 403 to forbidden', async () => {
    globalThis.fetch = (async () => new Response('', { status: 401 })) as typeof fetch;
    const unauthorized = await new HttpStepUpVerificationAdapter(configFor('service-secret-123'))
      .verify(input)
      .catch((error: unknown) => error);
    expect(unauthorized).toBeInstanceOf(UnauthorizedException);
    expect((unauthorized as UnauthorizedException).getResponse()).toMatchObject({
      code: 'STEP_UP_REQUIRED',
    });

    globalThis.fetch = (async () => new Response('', { status: 403 })) as typeof fetch;
    await expect(
      new HttpStepUpVerificationAdapter(configFor('service-secret-123')).verify(input),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('maps S1 5xx to 503', async () => {
    globalThis.fetch = (async () => new Response('', { status: 500 })) as typeof fetch;

    await expect(
      new HttpStepUpVerificationAdapter(configFor('service-secret-123')).verify(input),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('does not retry after a transport failure and fails closed', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      new HttpStepUpVerificationAdapter(configFor('service-secret-123')).verify(input),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the service token is not configured', async () => {
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      new HttpStepUpVerificationAdapter(configFor(undefined)).verify(input),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('opens the circuit after repeated failures and fails fast', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const adapter = new HttpStepUpVerificationAdapter(configFor('service-secret-123'));

    for (let attempt = 0; attempt < 6; attempt += 1) {
      await expect(adapter.verify(input)).rejects.toBeInstanceOf(ServiceUnavailableException);
    }

    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
