import { Injectable } from '@nestjs/common';
import type { AuthPrincipal } from './entities/auth-principal.entity';
import {
  isAllowed as accessAllows,
  policyFor,
  type RouteAccess,
  type RouteRule,
} from './route-policy';

/**
 * Application class from the approved S-subsystem class diagram.
 *
 * Authorization is default-deny: a route without a documented rule is denied.
 * Ownership (`owner` in the endpoint table) is not decidable here; the owning
 * service rechecks it before it acts.
 */
@Injectable()
export class RbacPolicy {
  ruleFor(method: string, path: string): RouteRule | undefined {
    return policyFor(method, path);
  }

  isAllowed(principal: AuthPrincipal, access: RouteAccess): boolean {
    return accessAllows(principal, access);
  }

  isDefaultDeny(): boolean {
    return true;
  }
}
