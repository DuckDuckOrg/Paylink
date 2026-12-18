import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ALLOWED_ACTOR_TYPES } from './actor-types.decorator';
import { ActorContextPort, type ActorContext, type ActorType } from './ports/actor-context.port';

/**
 * Default-deny recheck in the owning service: a route must name its actor
 * types, the caller must carry verified S1 principal headers, and the actor
 * type must be one of them. The actor is attached for the handler and for
 * idempotency scoping.
 */
@Injectable()
export class PaymentActorGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly actors: ActorContextPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const allowed = this.reflector.getAllAndOverride<ActorType[] | undefined>(ALLOWED_ACTOR_TYPES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!allowed || allowed.length === 0) {
      throw new ForbiddenException('This route has no actor policy.');
    }

    const actor: ActorContext = await this.actors.current();
    if (!allowed.includes(actor.actorType)) {
      throw new ForbiddenException('Actor type is not allowed on this route.');
    }

    context.switchToHttp().getRequest<Request & { actor?: ActorContext }>().actor = actor;
    return true;
  }
}
