export type ServiceKey = 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 's7';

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
