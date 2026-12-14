import type { AccountView } from '../entities/account-view.entity';

/**
 * Identity reads from Better Auth. `authenticate` verifies the first factor
 * without creating a session, so no token exists before the OTP check.
 *
 * `username` is the unique email Better Auth stores for the identity; it is
 * the only login key the identity model owns.
 */
export abstract class AccountLookupPort {
  abstract getAccount(actorId: string): Promise<AccountView | null>;
  abstract authenticate(username: string, password: string): Promise<AccountView | null>;
}
