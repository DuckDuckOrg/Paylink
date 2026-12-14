import { Injectable } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import type { IssuedSession } from '../entities/token-pair.entity';
import { SessionRepository } from '../ports/session-repository.port';

interface InternalSessionAdapter {
  createSession(userId: string): Promise<{ id: string; token: string; expiresAt: Date }>;
  deleteSession(token: string): Promise<void>;
}

interface AuthWithInternalAdapter {
  api: Record<string, never>;
  $context: Promise<{ internalAdapter: InternalSessionAdapter }>;
}

/**
 * Session operations through Better Auth's own machinery.
 *
 * Rotation is create-then-revoke: if the revoke fails the new session is
 * revoked as compensation, so a caller never keeps two live sessions.
 */
@Injectable()
export class BetterAuthSessionAdapter extends SessionRepository {
  constructor(private readonly auth: AuthService<AuthWithInternalAdapter>) {
    super();
  }

  private async adapter(): Promise<InternalSessionAdapter> {
    return (await this.auth.instance.$context).internalAdapter;
  }

  async issue(actorId: string): Promise<IssuedSession> {
    const session = await (await this.adapter()).createSession(actorId);
    return { sessionId: session.id, accessToken: session.token, expiresAt: session.expiresAt };
  }

  async rotate(actorId: string, currentAccessToken: string): Promise<IssuedSession> {
    const next = await this.issue(actorId);
    try {
      await this.revoke(currentAccessToken);
    } catch (error) {
      await this.revoke(next.accessToken).catch(() => undefined);
      throw error;
    }
    return next;
  }

  async revoke(accessToken: string): Promise<void> {
    // deleteSession is a delete-by-token: a second call is a no-op.
    await (await this.adapter()).deleteSession(accessToken);
  }
}
