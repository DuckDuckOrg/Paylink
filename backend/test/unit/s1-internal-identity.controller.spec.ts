import { jest } from '@jest/globals';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { InternalIdentityController } from '../../apps/s1-access-security/src/auth-rbac/internal-identity.controller';

const BODY = {
  phone: '01412509748',
  password: 'password123',
  fullName: 'Test User',
  requestedActorType: 'CUSTOMER' as const,
  provisioningKey: 'pk-1',
};

const make = () => {
  const auth = { api: { signUpEmail: jest.fn(async () => ({ user: { id: 'u-1' } })) } };
  const prisma = {
    user: {
      findUnique: jest.fn(
        async (): Promise<{ id: string; provisioningKey?: string | null } | null> => null,
      ),
      update: jest.fn(async () => ({})),
    },
  };
  const config = {
    get: (key: string) => (key === 'internalServiceToken' ? 'internal-token-1234' : undefined),
  };
  return {
    controller: new InternalIdentityController(auth as never, prisma as never, config as never),
    auth,
    prisma,
  };
};

describe('S1 internal identity provisioning', () => {
  it('rejects a missing or wrong service token', async () => {
    const h = make();
    await expect(h.controller.provision(BODY)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(h.controller.provision(BODY, 'wrong')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(h.auth.api.signUpEmail).not.toHaveBeenCalled();
  });

  it('creates a Better Auth user keyed by phone and returns the actor id', async () => {
    const h = make();
    await expect(h.controller.provision(BODY, 'internal-token-1234')).resolves.toEqual({
      actorId: 'u-1',
      status: 'CREATED',
    });
    expect(h.auth.api.signUpEmail).toHaveBeenCalledWith({
      body: {
        email: '01412509748@paylink.local',
        password: 'password123',
        name: 'Test User',
      },
    });
    expect(h.prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u-1' },
      data: { provisioningKey: 'pk-1' },
    });
  });

  it('replays an existing identity without a second sign-up', async () => {
    const h = make();
    h.prisma.user.findUnique.mockResolvedValueOnce({ id: 'u-9', provisioningKey: 'pk-1' });
    await expect(h.controller.provision(BODY, 'internal-token-1234')).resolves.toEqual({
      actorId: 'u-9',
      status: 'REPLAYED',
    });
    expect(h.auth.api.signUpEmail).not.toHaveBeenCalled();
  });

  it('rejects a replay with a different provisioning key', async () => {
    const h = make();
    h.prisma.user.findUnique.mockResolvedValueOnce({
      id: 'u-9',
      provisioningKey: 'pk-original',
    });

    await expect(h.controller.provision(BODY, 'internal-token-1234')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(h.auth.api.signUpEmail).not.toHaveBeenCalled();
  });

  it('rejects a replay of a legacy identity with no stored provisioning key', async () => {
    const h = make();
    h.prisma.user.findUnique.mockResolvedValueOnce({ id: 'u-legacy' });

    await expect(h.controller.provision(BODY, 'internal-token-1234')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(h.auth.api.signUpEmail).not.toHaveBeenCalled();
  });

  it('treats a concurrent unique-email race as a replay only with the same key', async () => {
    const h = make();
    h.auth.api.signUpEmail.mockRejectedValueOnce(new Error('unique'));
    h.prisma.user.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'u-10', provisioningKey: 'pk-1' });

    await expect(h.controller.provision(BODY, 'internal-token-1234')).resolves.toEqual({
      actorId: 'u-10',
      status: 'REPLAYED',
    });
  });
});
