import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthorizationGuard } from '../../apps/s1-access-security/src/auth-rbac/authorization.guard';
import { IS_PUBLIC_KEY } from '../../apps/s1-access-security/src/auth-rbac/decorators/public.decorator';
import type {
  AuthPrincipal,
  Role,
} from '../../apps/s1-access-security/src/auth-rbac/entities/auth-principal.entity';
import { principalFromSession } from '../../apps/s1-access-security/src/auth-rbac/adapters/better-auth-session-verifier.adapter';
import { SessionVerifier } from '../../apps/s1-access-security/src/auth-rbac/ports/session-verifier.port';
import { RbacPolicy } from '../../apps/s1-access-security/src/auth-rbac/rbac-policy.service';
import {
  HUMAN_ROLES,
  ROUTE_POLICY,
  isAllowed,
  type HumanRole,
  type RouteRule,
} from '../../apps/s1-access-security/src/auth-rbac/route-policy';

class FakeSessions extends SessionVerifier {
  principal: AuthPrincipal | null = null;
  readonly tokens: string[] = [];

  async verify(token: string): Promise<AuthPrincipal | null> {
    this.tokens.push(token);
    return token === 'valid' ? this.principal : null;
  }
}

const principalFor = (role: HumanRole | 'SYSTEM'): AuthPrincipal => {
  if (role === 'CUSTOMER') {
    return { actorId: 'customer-1', actorType: 'CUSTOMER', role: null, sessionId: 's-1' };
  }
  if (role === 'AGENT') {
    return { actorId: 'agent-1', actorType: 'AGENT', role: null, sessionId: 's-1' };
  }
  if (role === 'SYSTEM') {
    return { actorId: 'system-1', actorType: 'SYSTEM', role: 'SYSTEM', sessionId: 's-1' };
  }

  return { actorId: 'staff-1', actorType: 'STAFF', role: role as Role, sessionId: 's-1' };
};

const concretePath = (path: string) => path.replace(/\{\w+\}/g, 'id-1');

function contextFor(options: {
  method: string;
  path: string;
  authorization?: string;
  headers?: Record<string, string>;
  handler?: unknown;
  controller?: unknown;
}): ExecutionContext {
  const request = {
    method: options.method,
    path: options.path,
    originalUrl: options.path,
    url: options.path,
    headers: {
      ...(options.authorization ? { authorization: options.authorization } : {}),
      ...options.headers,
    },
  };

  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => options.handler ?? function handler() {},
    getClass: () => options.controller ?? class Controller {},
  } as unknown as ExecutionContext;
}

function build(principal: AuthPrincipal | null = null) {
  const sessions = new FakeSessions();
  sessions.principal = principal;
  const guard = new AuthorizationGuard(new Reflector(), sessions, new RbacPolicy());

  return { guard, sessions };
}

const protectedRule = ROUTE_POLICY.find(
  (rule) => rule.path === '/payments' && rule.method === 'GET',
) as RouteRule;

describe('F2 - S1 authorization guard', () => {
  it('rejects a protected route without a bearer token', async () => {
    const { guard } = build();

    await expect(
      guard.canActivate(contextFor({ method: 'GET', path: '/api/v1/payments' })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a malformed authorization header', async () => {
    const { guard } = build(principalFor('CUSTOMER'));

    await expect(
      guard.canActivate(
        contextFor({
          method: 'GET',
          path: '/api/v1/payments',
          authorization: 'Basic abc',
        }),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects an expired or revoked session', async () => {
    const { guard } = build(principalFor('CUSTOMER'));

    await expect(
      guard.canActivate(
        contextFor({
          method: 'GET',
          path: '/api/v1/payments',
          authorization: 'Bearer expired',
        }),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('attaches the verified principal and allows a documented role', async () => {
    const { guard } = build(principalFor('CUSTOMER'));
    const context = contextFor({
      method: 'GET',
      path: '/api/v1/payments',
      authorization: 'Bearer valid',
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(context.switchToHttp().getRequest().principal).toEqual(principalFor('CUSTOMER'));
  });

  it('returns 403 when the role is not allowed on the route', async () => {
    const { guard } = build(principalFor('ADMIN'));

    await expect(
      guard.canActivate(
        contextFor({
          method: 'POST',
          path: '/api/v1/payments',
          authorization: 'Bearer valid',
        }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('ignores spoofed actor headers and trusts only the verified session', async () => {
    const { guard } = build(principalFor('CUSTOMER'));

    await expect(
      guard.canActivate(
        contextFor({
          method: 'POST',
          path: '/api/v1/admin/fee-rules',
          authorization: 'Bearer valid',
          headers: {
            'x-actor-role': 'ADMIN',
            'x-actor-type': 'STAFF',
            'x-actor-id': 'staff-1',
          },
        }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies an authenticated caller on an undocumented route', async () => {
    const { guard } = build(principalFor('ADMIN'));

    await expect(
      guard.canActivate(
        contextFor({
          method: 'GET',
          path: '/api/v1/internal/nothing',
          authorization: 'Bearer valid',
        }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows @Public routes without a token', async () => {
    const { guard, sessions } = build();
    class PublicController {
      open(): void {}
    }
    Reflect.defineMetadata(IS_PUBLIC_KEY, true, PublicController);

    await expect(
      guard.canActivate(
        contextFor({
          method: 'POST',
          path: '/api/v1/webhooks/topupnet',
          controller: PublicController,
        }),
      ),
    ).resolves.toBe(true);
    expect(sessions.tokens).toEqual([]);
  });

  it('allows a policy-public route without the decorator', async () => {
    const { guard, sessions } = build();

    await expect(
      guard.canActivate(contextFor({ method: 'POST', path: '/api/v1/customers' })),
    ).resolves.toBe(true);
    expect(sessions.tokens).toEqual([]);
  });

  it.each(['/api/v1/health', '/api/v1/health/ready', '/api/v1/health/services'])(
    'allows the infrastructure probe %s without a token',
    async (path) => {
      const { guard } = build();

      await expect(guard.canActivate(contextFor({ method: 'GET', path }))).resolves.toBe(true);
    },
  );

  it('never lets SYSTEM through a non-public route', async () => {
    const { guard } = build(principalFor('SYSTEM'));

    for (const rule of ROUTE_POLICY.filter((candidate) => candidate.access !== 'public')) {
      await expect(
        guard.canActivate(
          contextFor({
            method: rule.method,
            path: `/api/v1${concretePath(rule.path)}`,
            authorization: 'Bearer valid',
          }),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('enforces every role on every documented route', async () => {
    for (const rule of ROUTE_POLICY) {
      for (const role of [...HUMAN_ROLES, 'SYSTEM'] as const) {
        const principal = principalFor(role);
        const { guard } = build(principal);
        const allowed =
          rule.access === 'public' ||
          (rule.access === 'authenticated' && role !== 'SYSTEM') ||
          (rule.access !== 'authenticated' &&
            rule.access !== 'public' &&
            rule.access.includes(role as HumanRole));

        const activation = guard.canActivate(
          contextFor({
            method: rule.method,
            path: `/api/v1${concretePath(rule.path)}`,
            authorization: 'Bearer valid',
          }),
        );

        if (allowed) {
          await expect(activation).resolves.toBe(true);
        } else {
          await expect(activation).rejects.toBeInstanceOf(ForbiddenException);
        }
      }
    }
  });

  it('keeps the policy executable and default-deny', () => {
    const policy = new RbacPolicy();

    expect(policy.isDefaultDeny()).toBe(true);
    expect(isAllowed(principalFor('CUSTOMER'), protectedRule.access)).toBe(true);
    expect(isAllowed(principalFor('AUDITOR'), protectedRule.access)).toBe(false);
  });
});

describe('F2 - Better Auth session mapping', () => {
  it('maps staff roles, customers and agents to an acting role', () => {
    expect(
      principalFromSession({
        session: { id: 's-1' },
        user: { id: 'u-1', role: 'ADMIN' },
      }),
    ).toEqual({
      actorId: 'u-1',
      actorType: 'STAFF',
      role: 'ADMIN',
      sessionId: 's-1',
      accountStatus: 'ACTIVE',
    });

    expect(
      principalFromSession({
        session: { id: 's-1' },
        user: { id: 'u-1', role: 'agent' },
      }),
    ).toEqual({
      actorId: 'u-1',
      actorType: 'AGENT',
      role: null,
      sessionId: 's-1',
      accountStatus: 'ACTIVE',
    });

    expect(
      principalFromSession({
        session: { id: 's-1' },
        user: { id: 'u-1', role: null },
      }),
    ).toEqual({
      actorId: 'u-1',
      actorType: 'CUSTOMER',
      role: null,
      sessionId: 's-1',
      accountStatus: 'ACTIVE',
    });
  });

  it('rejects banned users, unknown roles, SYSTEM and incomplete sessions', () => {
    expect(
      principalFromSession({
        session: { id: 's-1' },
        user: { id: 'u-1', role: 'ADMIN', banned: true },
      }),
    ).toBeNull();
    expect(
      principalFromSession({
        session: { id: 's-1' },
        user: { id: 'u-1', role: 'ROOT' },
      }),
    ).toBeNull();
    expect(
      principalFromSession({
        session: { id: 's-1' },
        user: { id: 'u-1', role: 'SYSTEM' },
      }),
    ).toBeNull();
    expect(principalFromSession({ user: { id: 'u-1', role: 'CUSTOMER' } })).toBeNull();
    expect(principalFromSession(null)).toBeNull();
  });
});
