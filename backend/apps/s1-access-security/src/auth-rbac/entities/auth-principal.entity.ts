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

/** Authenticated caller produced by the session verifier and attached to the request. */
export class AuthPrincipal {
  actorId!: string;
  actorType!: ActorType;
  role!: Role | null;
  sessionId!: string;
}
