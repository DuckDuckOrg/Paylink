import { HUMAN_ROLES, type AuthPrincipal, type HumanRole } from './domain/auth-principal';

/** Re-exported so the guard, its tests and the matrix read one role list. */
export { HUMAN_ROLES } from './domain/auth-principal';
export type { HumanRole } from './domain/auth-principal';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * `public` needs no token, `authenticated` accepts any human session, and a
 * role list is an allow-list. There is no implicit allow: no matching rule means
 * the guard answers `403` after authentication.
 */
export type RouteAccess = 'public' | 'authenticated' | readonly HumanRole[];

export interface RouteRule {
  method: HttpMethod;
  path: string;
  access: RouteAccess;
}

/**
 * The single executable copy of the `Roles` cells in
 * `docs/api/api-endpoints.md`. `backend/test/unit/route-policy.spec.ts` fails
 * when this table and the document disagree.
 *
 * `owner` cells are widened to the owning human roles at S1; whether the caller
 * owns that wallet, payment or notification is checked again by the owning
 * service before it acts.
 */
export const ROUTE_POLICY: readonly RouteRule[] = [
  // S1 — Auth & RBAC
  { method: 'POST', path: '/auth/login', access: 'public' },
  { method: 'POST', path: '/auth/otp/verify', access: 'public' },
  { method: 'POST', path: '/auth/token/refresh', access: 'public' },
  { method: 'POST', path: '/auth/logout', access: 'authenticated' },
  { method: 'POST', path: '/auth/step-up/challenge', access: 'authenticated' },
  { method: 'POST', path: '/auth/step-up', access: 'authenticated' },
  { method: 'GET', path: '/auth/me', access: 'authenticated' },

  // S1 — Webhook Ingress
  { method: 'POST', path: '/webhooks/topupnet', access: 'public' },

  // S2 — Accounts & Wallet
  { method: 'POST', path: '/customers', access: 'public' },
  { method: 'GET', path: '/customers', access: ['ADMIN', 'SUPPORT', 'AGENT'] },
  { method: 'POST', path: '/customers/{customerId}/verification', access: ['SUPPORT'] },
  {
    method: 'GET',
    path: '/wallets',
    access: ['ADMIN', 'SUPPORT', 'AGENT'],
  },
  {
    method: 'GET',
    path: '/wallets/{walletId}',
    access: ['CUSTOMER', 'AGENT', 'SUPPORT'],
  },
  {
    method: 'GET',
    path: '/wallets/{walletId}/transactions',
    access: ['CUSTOMER', 'AGENT', 'SUPPORT'],
  },
  { method: 'POST', path: '/wallets/{walletId}/top-ups', access: ['CUSTOMER', 'AGENT'] },
  { method: 'POST', path: '/accounts/{accountId}/block', access: ['SUPPORT'] },
  { method: 'POST', path: '/accounts/{accountId}/unblock', access: ['SUPPORT'] },

  // S2 — Audit Trail
  { method: 'GET', path: '/audit-records', access: ['SUPPORT', 'AUDITOR'] },
  { method: 'GET', path: '/audit-records/{auditId}', access: ['SUPPORT', 'AUDITOR'] },

  // S3 — Payment Processing
  { method: 'POST', path: '/payments/{paymentRef}/refunds', access: ['CUSTOMER', 'AGENT'] },
  { method: 'POST', path: '/refunds/{refundRequestId}/approve', access: ['SUPPORT'] },
  { method: 'POST', path: '/refunds/{refundRequestId}/reject', access: ['SUPPORT'] },
  {
    method: 'POST',
    path: '/billers/{billerId}/services/{serviceId}/inquiries',
    access: ['CUSTOMER', 'AGENT'],
  },
  { method: 'POST', path: '/payments', access: ['CUSTOMER', 'AGENT'] },
  { method: 'GET', path: '/payments', access: ['CUSTOMER', 'AGENT', 'SUPPORT'] },
  { method: 'GET', path: '/payments/{paymentRef}', access: ['CUSTOMER', 'AGENT', 'SUPPORT'] },
  {
    method: 'GET',
    path: '/payments/{paymentRef}/history',
    access: ['CUSTOMER', 'AGENT', 'SUPPORT'],
  },
  { method: 'POST', path: '/support/payments/{paymentRef}/resolution', access: ['SUPPORT'] },

  // S3 — Fees & Commissions
  { method: 'GET', path: '/admin/fee-rules', access: ['ADMIN', 'AUDITOR'] },
  { method: 'POST', path: '/admin/fee-rules', access: ['ADMIN'] },
  { method: 'GET', path: '/admin/promotions', access: ['ADMIN', 'AUDITOR'] },
  { method: 'POST', path: '/admin/promotions', access: ['ADMIN'] },
  { method: 'PATCH', path: '/admin/promotions/{promotionId}', access: ['ADMIN'] },

  // S4 — Fraud Checks
  { method: 'GET', path: '/admin/limit-rules', access: ['ADMIN', 'AUDITOR'] },
  { method: 'POST', path: '/admin/limit-rules', access: ['ADMIN'] },

  // S5 — Biller Catalog
  { method: 'GET', path: '/billers', access: ['CUSTOMER', 'AGENT', 'ADMIN'] },
  {
    method: 'GET',
    path: '/billers/{billerId}/services/{serviceId}/fields',
    access: ['CUSTOMER', 'AGENT', 'ADMIN'],
  },
  { method: 'POST', path: '/admin/billers', access: ['ADMIN'] },
  { method: 'PATCH', path: '/admin/billers/{billerId}', access: ['ADMIN'] },
  { method: 'POST', path: '/admin/billers/{billerId}/disable', access: ['ADMIN'] },

  // S6 — Notifications
  { method: 'GET', path: '/notifications', access: ['CUSTOMER', 'AGENT'] },
  { method: 'GET', path: '/notifications/{notificationId}', access: ['CUSTOMER', 'AGENT'] },

  // S7 — Reconciliation Engine
  { method: 'GET', path: '/reconciliation/reports', access: ['SUPPORT', 'AUDITOR'] },
  { method: 'GET', path: '/reconciliation/reports/{runId}', access: ['SUPPORT', 'AUDITOR'] },
  {
    method: 'GET',
    path: '/reconciliation/discrepancies',
    access: ['SUPPORT', 'AUDITOR'],
  },

  // S7 — Admin Analytics
  { method: 'GET', path: '/admin/analytics/daily-totals', access: ['ADMIN', 'AUDITOR'] },
];

/** Infrastructure probes are not part of the public API contract. */
export const PUBLIC_HEALTH_PATHS: readonly string[] = [
  '/health',
  '/health/ready',
  '/health/services',
];

/** Accepts a request path with or without the `/api/v1` prefix and query. */
export function normalizePath(path: string): string {
  const pathname = path.split('?')[0] || '/';
  const stripped = pathname.replace(/^\/api\/v1(?=\/|$)/, '');
  const withSlash = stripped.startsWith('/') ? stripped : `/${stripped}`;

  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
}

const escapeSegment = (segment: string): string => segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const matcherFor = (path: string): RegExp => {
  const pattern = path
    .split('/')
    .map((segment) => (/^\{\w+\}$/.test(segment) ? '[^/]+' : escapeSegment(segment)))
    .join('/');

  return new RegExp(`^${pattern}$`);
};

const MATCHERS = ROUTE_POLICY.map((rule) => ({ rule, matcher: matcherFor(rule.path) }));

export function isPublicHealthPath(path: string): boolean {
  return PUBLIC_HEALTH_PATHS.includes(normalizePath(path));
}

/** Default-deny: an undocumented route has no rule and therefore no access. */
export function policyFor(method: string, path: string): RouteRule | undefined {
  const normalized = normalizePath(path);
  const upper = method.toUpperCase();

  return MATCHERS.find(({ rule, matcher }) => rule.method === upper && matcher.test(normalized))
    ?.rule;
}

/** Customers and agents carry no staff role; their actor type is the role. */
export function effectiveRole(principal: AuthPrincipal): HumanRole | null {
  if (principal.actorType === 'CUSTOMER') {
    return 'CUSTOMER';
  }
  if (principal.actorType === 'AGENT') {
    return 'AGENT';
  }
  if (
    principal.actorType === 'STAFF' &&
    principal.role !== null &&
    HUMAN_ROLES.includes(principal.role as HumanRole)
  ) {
    return principal.role as HumanRole;
  }

  return null;
}

export function isAllowed(principal: AuthPrincipal, access: RouteAccess): boolean {
  if (access === 'public') {
    return true;
  }

  // SYSTEM is internal-only. It never reaches a public route through S1.
  if (principal.actorType === 'SYSTEM' || principal.role === 'SYSTEM') {
    return false;
  }

  const role = effectiveRole(principal);
  if (role === null) {
    return false;
  }

  return access === 'authenticated' || access.includes(role);
}
