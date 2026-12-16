import { Injectable } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { classifyRole, type AuthPrincipal } from '../domain/auth-principal';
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

  const classified = classifyRole(result.user.role);
  if (!classified) {
    return null;
  }

  return {
    actorId: userId,
    actorType: classified.actorType,
    role: classified.role,
    sessionId,
    accountStatus: 'ACTIVE',
  };
}

@Injectable()
export class BetterAuthSessionVerifier extends SessionVerifier {
  constructor(private readonly auth: AuthService<AuthWithSessionApi>) {
    super();
  }

  async verify(token: string): Promise<AuthPrincipal | null> {
    let result: SessionResult | null;
    try {
      result = await this.auth.api.getSession({
        headers: new Headers({ authorization: `Bearer ${token}` }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Session verification unavailable: ${message}`, { cause: error });
    }

    return principalFromSession(result);
  }
}
