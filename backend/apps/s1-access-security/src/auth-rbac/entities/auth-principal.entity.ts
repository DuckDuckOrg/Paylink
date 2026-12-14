/** Human roles a request may act as at S1. SYSTEM is internal-only. */
export const HUMAN_ROLES = ['CUSTOMER', 'AGENT', 'ADMIN', 'SUPPORT', 'AUDITOR'] as const;

export type HumanRole = (typeof HUMAN_ROLES)[number];

/** Staff roles are carried on the user record; customers and agents are not. */
export const STAFF_ROLES: readonly HumanRole[] = ['ADMIN', 'SUPPORT', 'AUDITOR'];

/** Roles that can be granted to a session. Customers and agents are actor types. */
export type Role = HumanRole | 'SYSTEM';

/**
 * Actor type from the API contract. It is not the same thing as a staff role:
 * a customer and an agent carry no role at all, and SYSTEM never crosses the
 * gateway.
 */
export type ActorType = 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';

/** Account state from the API contract. A blocked actor never holds a session. */
export type AccountStatus = 'ACTIVE' | 'BLOCKED';

/** Authenticated caller produced by the session verifier and attached to the request. */
export class AuthPrincipal {
  actorId!: string;
  actorType!: ActorType;
  role!: Role | null;
  sessionId!: string;
  accountStatus?: AccountStatus;
}

/**
 * Maps the role stored on a Better Auth user to the API's actor type and
 * staff role. `null` means the identity must be refused, never guessed.
 */
export function classifyRole(
  stored: string | null | undefined,
): { actorType: ActorType; role: Role | null } | null {
  const normalized = (stored ?? '').trim().toUpperCase();

  if (STAFF_ROLES.includes(normalized as HumanRole)) {
    return { actorType: 'STAFF', role: normalized as Role };
  }
  if (normalized === 'AGENT') {
    return { actorType: 'AGENT', role: null };
  }
  if (normalized === '' || normalized === 'CUSTOMER' || normalized === 'USER') {
    // Better Auth's default admin-plugin role is `user`; every self-registered
    // actor is a customer until a staff or agent role is assigned.
    return { actorType: 'CUSTOMER', role: null };
  }

  // SYSTEM and unknown role names are internal-only and never cross the
  // gateway. Fail closed instead of guessing.
  return null;
}
