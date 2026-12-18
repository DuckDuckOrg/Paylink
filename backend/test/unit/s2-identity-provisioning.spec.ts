import { jest } from '@jest/globals';
import { ServiceUnavailableException } from '@nestjs/common';
import { HttpIdentityProvisioningAdapter } from '../../apps/s2-account-ledger/src/account-ledger/http-identity-provisioning.adapter';
import {
  IdentityProvisioningConflictError,
  IdentityProvisioningUnavailableError,
} from '../../apps/s2-account-ledger/src/account-ledger/registration-provisioning.problem';

const COMMAND = {
  provisioningKey: 'pk-1',
  provisioningKeyVersion: 'v1',
  kid: 'k1',
  phone: '01412509748',
  password: 'password123',
  fullName: 'Test User',
  requestedActorType: 'CUSTOMER' as const,
};

const config = (values: Record<string, unknown>) =>
  ({ get: (key: string) => values[key] }) as never;

describe('S2 identity provisioning over S1 HTTP', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('posts phone, password and full name and returns the S1 actor', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ actorId: 'u-1', status: 'CREATED' }),
    }));
    globalThis.fetch = fetchMock as never;
    const adapter = new HttpIdentityProvisioningAdapter(
      config({
        serviceUrls: { s1: 'http://s1:3000' },
        internalServiceToken: 'internal-token-1234',
      }),
    );

    await expect(adapter.provision(COMMAND)).resolves.toEqual({
      actorId: 'u-1',
      status: 'CREATED',
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://s1:3000/api/v1/internal/identities');
    expect(init.headers).toMatchObject({ 'x-internal-service-token': 'internal-token-1234' });
    expect(JSON.parse(init.body as string)).toMatchObject({
      phone: '01412509748',
      password: 'password123',
      fullName: 'Test User',
      provisioningKey: 'pk-1',
    });
  });

  it('maps 409 to the conflict error and 5xx to the retryable error', async () => {
    const adapter = new HttpIdentityProvisioningAdapter(
      config({
        serviceUrls: { s1: 'http://s1:3000' },
        internalServiceToken: 'internal-token-1234',
      }),
    );

    globalThis.fetch = jest.fn(async () => ({ ok: false, status: 409 })) as never;
    await expect(adapter.provision(COMMAND)).rejects.toBeInstanceOf(
      IdentityProvisioningConflictError,
    );

    globalThis.fetch = jest.fn(async () => ({ ok: false, status: 503 })) as never;
    await expect(adapter.provision(COMMAND)).rejects.toBeInstanceOf(
      IdentityProvisioningUnavailableError,
    );
  });

  it('fails fast when S1 or the service token is not configured', async () => {
    const adapter = new HttpIdentityProvisioningAdapter(config({}));
    await expect(adapter.provision(COMMAND)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
