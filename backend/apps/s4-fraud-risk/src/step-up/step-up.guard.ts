import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { RequireStepUp, STEP_UP_ACTION } from './require-step-up.decorator';
import { StepUpVerificationPort } from './step-up-verification.port';

const header = (value: string | string[] | undefined): string | undefined =>
  (Array.isArray(value) ? value[0] : value) || undefined;

/**
 * Enforces step-up before a protected handler runs.
 *
 * Actor and session come from headers S1's gateway sets from the verified
 * principal. S4 is an internal service: it trusts those headers only because
 * the gateway strips client-supplied `x-actor-*` values and is the only edge.
 */
@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly verification: StepUpVerificationPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const action = this.reflector.getAllAndOverride<string | undefined>(STEP_UP_ACTION, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!action) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = header(request.headers['x-step-up-token']);
    const actorId = header(request.headers['x-actor-id']);
    const sessionId = header(request.headers['x-session-id']);

    if (!token) {
      throw new UnauthorizedException({
        message: 'A valid step-up token is required.',
        code: 'STEP_UP_REQUIRED',
      });
    }
    if (!actorId || !sessionId) {
      throw new ForbiddenException('Authenticated actor context is missing.');
    }

    await this.verification.verify({ token, action, actorId, sessionId });
    return true;
  }
}

export { RequireStepUp };
