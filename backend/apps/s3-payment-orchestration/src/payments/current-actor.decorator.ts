import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { ActorContext } from './ports/actor-context.port';

/** Reads the actor the `PaymentActorGuard` attached to the request. */
export const CurrentActor = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ActorContext => {
    const request = context.switchToHttp().getRequest<Request & { actor?: ActorContext }>();
    if (!request.actor) {
      throw new Error('CurrentActor used on a route without PaymentActorGuard');
    }
    return request.actor;
  },
);
