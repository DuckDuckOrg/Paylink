import type { IssuedSession } from '../entities/token-pair.entity';

/**
 * Session operations against Better Auth's own session store.
 *
 * The access token is the opaque Better Auth session token, so revocation on
 * block, role change or logout is immediate. S1 never writes the session table
 * through Prisma: this port is implemented by the Better Auth adapter.
 */
export abstract class SessionRepository {
  abstract issue(actorId: string): Promise<IssuedSession>;
  abstract rotate(actorId: string, currentAccessToken: string): Promise<IssuedSession>;
  abstract revoke(accessToken: string): Promise<void>;
}
