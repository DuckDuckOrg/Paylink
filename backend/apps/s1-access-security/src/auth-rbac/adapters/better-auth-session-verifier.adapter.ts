import { Injectable } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import {
  STAFF_ROLES,
  type ActorType,
  type AuthPrincipal,
  type HumanRole,
  type Role,
} from '../entities/auth-principal.entity';
import { SessionVerifier } from '../ports/session-verifier.port';

interface SessionResult {
  session?: { id?: string };
  user?: {
    id?: string;
    role?: string | null;
    banned?: boolean | null;
  };
}

type AuthWithSessionApi = {
  api: {
    getSession(input: { headers: Headers }): Promise<SessionResult | null>;
  };
};

/**
 * Better Auth owns the session store. This adapter is the only place that knows
 * the provider shape; the guard depends on the port.
 *
 * The access token is an opaque Better Auth session token. Revocation on block,
 * role change or logout is therefore immediate, which FR-29 requires.
 */
export function principalFromSession(result: SessionResult | null): AuthPrincipal | null {
  const userId = result?.user?.id;
  const sessionId = result?.session?.id;
  if (!userId || !sessionId || result?.user?.banned === true) {
    return null;
  }

  const normalized = (result.user.role ?? '').trim().toUpperCase();
  let actorType: ActorType;
  let role: Role | null = null;

  if (STAFF_ROLES.includes(normalized as HumanRole)) {
    actorType = 'STAFF';
    role = normalized as Role;
  } else if (normalized === 'AGENT') {
    actorType = 'AGENT';
  } else if (normalized === '' || normalized === 'CUSTOMER' || normalized === 'USER') {
    // Better Auth's default admin-plugin role is `user`; every self-registered
    // actor is a customer until a staff or agent role is assigned.
    actorType = 'CUSTOMER';
  } else {
    // SYSTEM and unknown role names are internal-only and never cross the
    // gateway. Fail closed instead of guessing.
    return null;
  }

  return { actorId: userId, actorType, role, sessionId };
}

@Injectable()
export class BetterAuthSessionVerifier extends SessionVerifier {
  constructor(private readonly auth: AuthService<AuthWithSessionApi>) {
    super();
  }

  async verify(token: string): Promise<AuthPrincipal | null> {
    const result = await this.auth.api.getSession({
      headers: new Headers({ authorization: `Bearer ${token}` }),
    });

    return principalFromSession(result);
  }
}
