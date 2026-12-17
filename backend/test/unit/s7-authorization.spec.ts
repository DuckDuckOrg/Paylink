import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  isAllowed,
  policyFor,
  type HumanRole,
} from '../../apps/s1-access-security/src/auth-rbac/route-policy';
import type { AuthPrincipal } from '../../apps/s1-access-security/src/auth-rbac/domain/auth-principal';

const repositoryRoot = join(fileURLToPath(new URL('.', import.meta.url)), '../../..');

const principal = (role: HumanRole): AuthPrincipal => ({
  actorId: randomUUID(),
  actorType: role === 'CUSTOMER' || role === 'AGENT' ? role : 'STAFF',
  role: role === 'CUSTOMER' || role === 'AGENT' ? null : role,
  sessionId: randomUUID(),
});

const cases: Array<[string, string, HumanRole[]]> = [
  ['GET', '/reconciliation/reports', ['SUPPORT', 'AUDITOR']],
  ['GET', '/reconciliation/reports/{runId}', ['SUPPORT', 'AUDITOR']],
  ['GET', '/reconciliation/discrepancies', ['SUPPORT', 'AUDITOR']],
  ['GET', '/admin/analytics/daily-totals', ['ADMIN', 'AUDITOR']],
];

describe('S7 authorization ownership', () => {
  it.each(cases)('%s %s is enforced by the S1 route policy', (method, path, roles) => {
    const rule = policyFor(method, path);
    expect(rule).toBeDefined();
    expect(rule?.access).toEqual(roles);

    for (const role of roles) {
      expect(isAllowed(principal(role), rule?.access ?? 'public')).toBe(true);
    }
  });

  it('denies roles outside each documented matrix', () => {
    const reconciliation = policyFor('GET', '/reconciliation/reports');
    const analytics = policyFor('GET', '/admin/analytics/daily-totals');

    expect(isAllowed(principal('ADMIN'), reconciliation?.access ?? 'public')).toBe(false);
    expect(isAllowed(principal('SUPPORT'), analytics?.access ?? 'public')).toBe(false);
    expect(isAllowed(principal('CUSTOMER'), reconciliation?.access ?? 'public')).toBe(false);
    expect(isAllowed(principal('AGENT'), analytics?.access ?? 'public')).toBe(false);
  });

  it('keeps S7 off the host network so the gateway cannot be bypassed', () => {
    const compose = readFileSync(join(repositoryRoot, 'docker/docker-compose.yml'), 'utf8');
    const block = compose.match(/\n {2}s7-reconciliation:\n([\s\S]*?)\n {2}\S/)?.[1] ?? '';

    expect(block).toContain('expose: ["3000"]');
    expect(block).not.toContain('ports:');
  });
});
