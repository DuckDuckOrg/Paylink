import { UnauthorizedException } from '@nestjs/common';
import { isUUID } from 'class-validator';

export type ActorType = 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';

export interface ActorContext {
  actorId: string;
  actorType: ActorType;
  roles: string[];
  sessionId?: string;
}

type HeaderValue = string | string[] | undefined;

const single = (value: HeaderValue): string | undefined =>
  Array.isArray(value) ? value[0] : value || undefined;

/**
 * Actor headers are trusted only because the S1 gateway is the only edge and
 * strips client-supplied `x-actor-*` values.
 */
export function actorFromHeaders(headers: Record<string, HeaderValue>): ActorContext {
  const actorId = single(headers['x-actor-id']);
  const actorType = single(headers['x-actor-type']) as ActorType | undefined;
  if (!actorId || !isUUID(actorId) || !actorType) {
    throw new UnauthorizedException('Authenticated actor context is missing');
  }
  return {
    actorId,
    actorType,
    roles: (single(headers['x-actor-roles']) ?? '')
      .split(',')
      .map((role) => role.trim())
      .filter(Boolean),
    sessionId: single(headers['x-session-id']),
  };
}

export function isSupport(actor: ActorContext): boolean {
  return actor.actorType === 'STAFF' && actor.roles.includes('SUPPORT');
}
