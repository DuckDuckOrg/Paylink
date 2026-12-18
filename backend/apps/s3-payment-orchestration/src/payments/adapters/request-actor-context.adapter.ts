import { ForbiddenException, Inject, Injectable, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { ACTOR_TYPES } from '@paylink/platform';
import type { Request } from 'express';
import { ActorContextPort, type ActorContext, type ActorType } from '../ports/actor-context.port';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const header = (value: string | string[] | undefined): string | undefined =>
  (Array.isArray(value) ? value[0] : value) || undefined;

/**
 * Reads the principal headers the S1 gateway derives from the verified
 * session. It never calls `/auth/me` and never reads S1's tables; missing or
 * malformed context fails closed.
 */
@Injectable({ scope: Scope.REQUEST })
export class RequestActorContextAdapter extends ActorContextPort {
  constructor(@Inject(REQUEST) private readonly request: Request) {
    super();
  }

  async current(): Promise<ActorContext> {
    const headers = this.request.headers ?? {};
    const actorId = header(headers['x-actor-id']);
    const actorType = header(headers['x-actor-type']);
    const sessionId = header(headers['x-session-id']);
    const roles = header(headers['x-actor-roles']);

    if (
      !actorId ||
      !UUID.test(actorId) ||
      !actorType ||
      !(ACTOR_TYPES as readonly string[]).includes(actorType) ||
      !sessionId
    ) {
      throw new ForbiddenException('Authenticated actor context is missing.');
    }

    return {
      actorId,
      actorType: actorType as ActorType,
      sessionId,
      roles: (roles ?? '')
        .split(',')
        .map((role) => role.trim())
        .filter(Boolean),
    };
  }
}
