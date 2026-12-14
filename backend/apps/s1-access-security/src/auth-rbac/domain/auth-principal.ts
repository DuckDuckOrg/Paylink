import { ACCOUNT_STATUSES, ACTOR_TYPES, type StaffRole } from '@paylink/platform';

export type ActorType = (typeof ACTOR_TYPES)[number];
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/**
 * The authenticated caller. This is a type only: S1-1/S1-2 own building it from
 * the session and the user's stored role. Nothing here writes a role.
 */
export interface AuthPrincipal {
  readonly actorId: string;
  readonly actorType: ActorType;
  readonly role: StaffRole | null;
  readonly accountStatus: AccountStatus;
  readonly sessionId: string;
}
