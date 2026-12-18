import { SetMetadata } from '@nestjs/common';
import type { ActorType } from './ports/actor-context.port';

export const ALLOWED_ACTOR_TYPES = 'allowed-actor-types';

/**
 * Lists the actor types a route accepts. The owning service rechecks this
 * after S1's gateway; a route without the metadata is denied by the guard.
 */
export const AllowedActorTypes = (...types: ActorType[]) => SetMetadata(ALLOWED_ACTOR_TYPES, types);
