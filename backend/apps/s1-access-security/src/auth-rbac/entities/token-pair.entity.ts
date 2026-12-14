import type { AuthPrincipal } from './auth-principal.entity';

/** A Better Auth session as S1 sees it: the access token is the session token. */
export class IssuedSession {
  sessionId!: string;
  accessToken!: string;
  expiresAt!: Date;
}

export class TokenPair {
  accessToken!: string;
  refreshToken!: string;
  tokenType!: 'Bearer';
  expiresAt!: Date;
  principal!: AuthPrincipal;
}
