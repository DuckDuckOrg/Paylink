import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { isUUID } from 'class-validator';

export type ActorType = 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';

export interface NotificationActor {
  actorId: string;
  actorType: ActorType;
}

type HeaderValue = string | string[] | undefined;

const ACTOR_TYPES: readonly ActorType[] = ['CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM'];

const single = (value: HeaderValue): string | undefined =>
  Array.isArray(value) ? value[0] : value || undefined;

/**
 * Actor headers are trusted only because the S1 gateway is the only edge and
 * strips client-supplied `x-actor-*` values.
 *
 * shortcut: duplicated from S2's actor-context; move to @paylink/platform when
 * a third service needs it.
 */
export function actorFromHeaders(headers: Record<string, HeaderValue>): NotificationActor {
  const actorId = single(headers['x-actor-id']);
  const actorType = single(headers['x-actor-type']) as ActorType | undefined;
  if (!actorId || !isUUID(actorId) || !actorType || !ACTOR_TYPES.includes(actorType)) {
    throw new UnauthorizedException('Authenticated actor context is missing');
  }
  return { actorId, actorType };
}

export function requireNotificationReader(actor: NotificationActor): void {
  if (actor.actorType !== 'CUSTOMER' && actor.actorType !== 'AGENT') {
    throw new ForbiddenException('Only the notification owner may read it');
  }
}
