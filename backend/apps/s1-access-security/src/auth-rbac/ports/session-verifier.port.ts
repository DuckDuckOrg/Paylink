import type { AuthPrincipal } from '../entities/auth-principal.entity';

/**
 * Verifies a bearer access token and returns the acting principal.
 *
 * `null` means the token is missing, expired, revoked, banned or not a session
 * this service accepts. The guard turns that into `401`, never `403`.
 */
export abstract class SessionVerifier {
  abstract verify(token: string): Promise<AuthPrincipal | null>;
}
