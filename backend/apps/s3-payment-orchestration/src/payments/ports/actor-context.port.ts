import { ACTOR_TYPES } from '@paylink/platform';

export type ActorType = (typeof ACTOR_TYPES)[number];

/**
 * The verified caller as described by the S1 gateway.
 *
 * `x-actor-id`, `x-actor-type`, `x-session-id` and `x-actor-roles` are trusted
 * only behind the gateway, which strips client-supplied values and rebuilds
 * them from the verified session (INTERNAL-CONTRACTS.md). Roles are
 * informational here: S1's route policy remains the only role source.
 */
export interface ActorContext {
  actorId: string;
  actorType: ActorType;
  sessionId: string;
  roles: string[];
}

export abstract class ActorContextPort {
  abstract current(): Promise<ActorContext>;
}
