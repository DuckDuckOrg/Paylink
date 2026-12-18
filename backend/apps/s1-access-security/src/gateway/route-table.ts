export type ServiceKey = 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 's7';
export type RouteId = ServiceKey;
export interface RouteConfig {
  service: ServiceKey;
  pattern: RegExp;
  /** Forward `X-Step-Up-Token` only to operations that declare step-up. */
  stepUp: boolean;
}

const normalize = (path: string): string =>
  path.split('?')[0].replace(/^\/api\/v1(?=\/|$)/, '') || '/';

/**
 * Mirrors the `StepUpToken` parameter in `docs/api/openapi.yaml`. A step-up
 * token is a credential: forwarding it to every downstream would leak it.
 */
const stepUpRoutes: Array<{ method: string; pattern: RegExp }> = [
  { method: 'POST', pattern: /^\/customers\/[^/]+\/verification$/ },
  { method: 'POST', pattern: /^\/accounts\/[^/]+\/block$/ },
  { method: 'POST', pattern: /^\/accounts\/[^/]+\/unblock$/ },
  { method: 'POST', pattern: /^\/refunds\/[^/]+\/approve$/ },
  { method: 'POST', pattern: /^\/refunds\/[^/]+\/reject$/ },
  { method: 'POST', pattern: /^\/admin\/fee-rules$/ },
  { method: 'POST', pattern: /^\/admin\/promotions$/ },
  { method: 'PATCH', pattern: /^\/admin\/promotions\/[^/]+$/ },
  { method: 'POST', pattern: /^\/admin\/limit-rules$/ },
  { method: 'POST', pattern: /^\/support\/payments\/[^/]+\/resolution$/ },
];

export function requiresStepUp(method: string, path: string): boolean {
  const normalized = normalize(path);
  const verb = method.toUpperCase();
  return stepUpRoutes.some((route) => route.method === verb && route.pattern.test(normalized));
}

export function matchRoute(method: string, path: string): RouteConfig | undefined {
  const service = serviceForPath(path);
  if (!service || service === 's1') return undefined;
  const normalized = normalize(path);
  const route = routes.find((r) => r.pattern.test(normalized));
  return {
    service,
    pattern: route?.pattern ?? /.*/,
    stepUp: requiresStepUp(method, path),
  };
}

/**
 * Longest-prefix wins: the inquiry path belongs to S3 even though the catalog
 * paths under `/billers` belong to S5. Refund routes always go to S3, the only
 * refund owner. Keep this table in step with `docs/api/openapi.yaml`; the
 * route-table test fails otherwise.
 */
const routes: Array<{ pattern: RegExp; service: ServiceKey }> = [
  { pattern: /^\/auth(\/|$)/, service: 's1' },
  { pattern: /^\/webhooks(\/|$)/, service: 's1' },
  { pattern: /^\/customers(\/|$)/, service: 's2' },
  { pattern: /^\/wallets(\/|$)/, service: 's2' },
  { pattern: /^\/accounts(\/|$)/, service: 's2' },
  { pattern: /^\/audit-records(\/|$)/, service: 's2' },
  { pattern: /^\/refunds(\/|$)/, service: 's3' },
  { pattern: /^\/payments\/[^/]+\/refunds(\/|$)/, service: 's3' },
  { pattern: /^\/billers\/[^/]+\/services\/[^/]+\/inquiries(\/|$)/, service: 's3' },
  { pattern: /^\/billers(\/|$)/, service: 's5' },
  { pattern: /^\/payments(\/|$)/, service: 's3' },
  { pattern: /^\/support(\/|$)/, service: 's3' },
  { pattern: /^\/admin\/fee-rules(\/|$)/, service: 's3' },
  { pattern: /^\/admin\/promotions(\/|$)/, service: 's3' },
  { pattern: /^\/admin\/limit-rules(\/|$)/, service: 's4' },
  { pattern: /^\/admin\/billers(\/|$)/, service: 's5' },
  { pattern: /^\/admin\/analytics(\/|$)/, service: 's7' },
  { pattern: /^\/notifications(\/|$)/, service: 's6' },
  { pattern: /^\/reconciliation(\/|$)/, service: 's7' },
];

/** Accepts the public path with or without the `/api/v1` prefix. */
export function serviceForPath(path: string): ServiceKey | undefined {
  const pathname = path.split('?')[0].replace(/^\/api\/v1(?=\/|$)/, '');
  const normalized = pathname.startsWith('/') ? pathname : `/${pathname}`;

  return routes.find((route) => route.pattern.test(normalized))?.service;
}
