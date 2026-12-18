import { Injectable } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { verifyPassword } from 'better-auth/crypto';
import { AccountView } from '../domain/account-view';
import { classifyRole } from '../domain/auth-principal';
import { AccountLookupPort } from '../ports/account-lookup-port.port';

interface BetterAuthUser {
  id: string;
  email: string;
  role?: string | null;
  banned?: boolean | null;
}

interface InternalAdapter {
  findUserByEmail(
    email: string,
    options?: { includeAccounts: boolean },
  ): Promise<{ user: BetterAuthUser; accounts: Array<{ password?: string | null }> } | null>;
  findUserById(userId: string): Promise<BetterAuthUser | null>;
  findCredentialAccount(userId: string): Promise<{ password?: string | null } | null>;
}

interface AuthWithInternalAdapter {
  api: Record<string, never>;
  $context: Promise<{ internalAdapter: InternalAdapter }>;
}

/** Phone-derived Better Auth emails are `{phone}@paylink.local`. */
const PAYLINK_PHONE_EMAIL = /^(01[0-9]{9})@paylink\.local$/i;

function phoneFromEmail(email: string): string | null {
  const match = PAYLINK_PHONE_EMAIL.exec(email.trim());
  return match ? match[1] : null;
}

function toAccountView(user: BetterAuthUser): AccountView | null {
  const classified = classifyRole(user.role);
  if (!classified) {
    return null;
  }

  return {
    actorId: user.id,
    actorType: classified.actorType,
    role: classified.role,
    accountStatus: user.banned === true ? 'BLOCKED' : 'ACTIVE',
    email: user.email,
    phone: phoneFromEmail(user.email),
  };
}

/**
 * Reads identities from Better Auth. No write: the identity tables stay
 * Better Auth's only copy, and password hashes never leave this adapter.
 */
@Injectable()
export class BetterAuthAccountLookupAdapter extends AccountLookupPort {
  constructor(private readonly auth: AuthService<AuthWithInternalAdapter>) {
    super();
  }

  private async adapter(): Promise<InternalAdapter> {
    return (await this.auth.instance.$context).internalAdapter;
  }

  async getAccount(actorId: string): Promise<AccountView | null> {
    const user = await (await this.adapter()).findUserById(actorId);
    return user ? toAccountView(user) : null;
  }

  async authenticate(username: string, password: string): Promise<AccountView | null> {
    const adapter = await this.adapter();
    const found = await adapter.findUserByEmail(username, { includeAccounts: true });
    if (!found) {
      return null;
    }

    const credential = await adapter.findCredentialAccount(found.user.id);
    const hash =
      credential?.password ?? found.accounts.find((account) => account.password)?.password;
    if (!hash || !(await verifyPassword({ hash, password }))) {
      return null;
    }

    return toAccountView(found.user);
  }
}
