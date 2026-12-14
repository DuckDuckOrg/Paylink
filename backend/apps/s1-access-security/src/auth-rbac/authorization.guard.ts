import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from './decorators/public.decorator';
import type { AuthPrincipal } from './entities/auth-principal.entity';
import { SessionVerifier } from './ports/session-verifier.port';
import { RbacPolicy } from './rbac-policy.service';
import { isPublicHealthPath } from './route-policy';

type RequestWithPrincipal = Request & { principal?: AuthPrincipal };

export function bearerToken(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) {
    return null;
  }

  const match = /^Bearer\s+(\S+)$/i.exec(value.trim());
  return match?.[1] ?? null;
}

/**
 * The single authentication and role gate for the public entry point.
 *
 * Order matters: identity first (`401`), then policy (`403`). Actor identity and
 * role always come from the verified session; `X-Actor-*` headers are ignored.
 */
@Injectable()
export class AuthorizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionVerifier,
    private readonly policy: RbacPolicy,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithPrincipal>();
    const path = request.path ?? request.originalUrl ?? request.url;

    const markedPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (markedPublic || isPublicHealthPath(path)) {
      return true;
    }

    const rule = this.policy.ruleFor(request.method, path);
    if (rule?.access === 'public') {
      return true;
    }

    const token = bearerToken(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException('Missing bearer token.');
    }

    const principal = await this.sessions.verify(token);
    if (!principal) {
      throw new UnauthorizedException('Invalid, expired or revoked session.');
    }

    request.principal = principal;

    if (!rule) {
      throw new ForbiddenException('No authorization policy allows this route.');
    }

    if (!this.policy.isAllowed(principal, rule.access)) {
      throw new ForbiddenException('The authenticated role is not allowed on this route.');
    }

    return true;
  }
}
