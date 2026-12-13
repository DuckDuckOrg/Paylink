import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HUMAN_ROLES,
  PUBLIC_HEALTH_PATHS,
  ROUTE_POLICY,
  isPublicHealthPath,
  normalizePath,
  policyFor,
  type HumanRole,
  type RouteAccess,
} from '../../apps/s1-access-security/src/auth-rbac/route-policy';
import {
  HUMAN_ROLES as ENTITY_HUMAN_ROLES,
  STAFF_ROLES,
} from '../../apps/s1-access-security/src/auth-rbac/entities/auth-principal.entity';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../..');
const repositoryRoot = join(root, '..');
const read = (path: string) => readFileSync(join(repositoryRoot, path), 'utf8');

interface Operation {
  method: string;
  path: string;
  operationId: string;
}

/** Every operation under `paths:` in the OpenAPI contract. */
function openApiOperations(): Operation[] {
  const lines = read('docs/api/openapi.yaml').split('\n');
  const operations: Operation[] = [];
  let path: string | undefined;
  let method: string | undefined;

  for (const line of lines) {
    const pathMatch = line.match(/^ {2}(\/\S*):\s*$/);
    if (pathMatch) {
      path = pathMatch[1];
      method = undefined;
      continue;
    }
    const methodMatch = line.match(/^ {4}(get|post|put|patch|delete):\s*$/);
    if (methodMatch && path) {
      method = methodMatch[1].toUpperCase();
      operations.push({ method, path, operationId: '' });
      continue;
    }
    const operationMatch = line.match(/^ {6}operationId: (\S+)\s*$/);
    if (operationMatch && method) {
      operations[operations.length - 1].operationId = operationMatch[1];
    }
  }

  return operations;
}

interface DocumentedRow {
  method: string;
  path: string;
  operationId: string;
  roles: string;
  auth: string;
}

/**
 * Endpoint rows from `docs/api/api-endpoints.md`. The `Roles` cell is always
 * the fifth column; tables either end there or add step-up/idempotency columns.
 */
function documentedRows(): DocumentedRow[] {
  const rows: DocumentedRow[] = [];

  for (const line of read('docs/api/api-endpoints.md').split('\n')) {
    const match = line.match(/^\|\s*\d+[a-z]?\s*\|\s*(GET|POST|PUT|PATCH|DELETE)\s*\|/);
    if (!match) {
      continue;
    }
    const cells = line.split('|').map((cell) => cell.trim());
    const pathCell = cells[3].replace(/`/g, '');
    rows.push({
      method: match[1],
      path: pathCell,
      operationId: cells[4].replace(/`/g, ''),
      roles: cells[5],
      auth: cells[6] ?? '',
    });
  }

  return rows;
}

/**
 * The single normalization rule: document words to executable access. `owner`
 * widens to the human roles that may own the aggregate; SUPPORT is added when
 * the cell says so. Ownership itself is rechecked by the owning service.
 */
function documentedAccess(row: DocumentedRow): RouteAccess {
  const cell = row.roles.trim();
  const words = cell.replace(/\(.*?\)/g, '').trim();

  if (words === 'public' || words === 'TopUpNet') {
    return 'public';
  }
  if (words === 'any session') {
    return row.auth.includes('refresh token') ? 'public' : 'authenticated';
  }
  if (words === 'any authenticated') {
    return 'authenticated';
  }
  if (words.startsWith('owner')) {
    return words.includes('SUPPORT') ? ['CUSTOMER', 'AGENT', 'SUPPORT'] : ['CUSTOMER', 'AGENT'];
  }

  return words
    .split(',')
    .map((role) => role.trim().toUpperCase())
    .filter(Boolean) as HumanRole[];
}

const operations = openApiOperations();
const rows = documentedRows();
const key = (method: string, path: string) => `${method} ${path}`;

describe('F2 - route policy is the executable role matrix', () => {
  it('has one rule for every documented OpenAPI operation, and no extras', () => {
    expect(operations).toHaveLength(44);

    const documented = operations.map((operation) => key(operation.method, operation.path));
    const executable = ROUTE_POLICY.map((rule) => key(rule.method, rule.path));

    expect(new Set(executable).size).toBe(executable.length);
    expect([...executable].sort()).toEqual([...documented].sort());
  });

  it.each(rows.map((row) => [`${row.method} ${row.path}`, row] as const))(
    'matches the documented roles for %s',
    (_label, row) => {
      const rule = ROUTE_POLICY.find(
        (candidate) => candidate.method === row.method && candidate.path === row.path,
      );

      expect(rule).toBeDefined();
      expect(rule?.access).toEqual(documentedAccess(row));
    },
  );

  it('never grants SYSTEM and only uses roles defined in requirements 2.1', () => {
    const requirements = read('docs/requirements.md').split('## 2.2')[0];

    expect(requirements).toContain('## 2.1');
    for (const role of HUMAN_ROLES) {
      expect(requirements.toLowerCase()).toContain(role.toLowerCase());
    }

    for (const rule of ROUTE_POLICY) {
      if (rule.access === 'public' || rule.access === 'authenticated') {
        continue;
      }
      expect(rule.access).not.toContain('SYSTEM' as never);
      for (const role of rule.access) {
        expect(HUMAN_ROLES).toContain(role);
      }
    }
  });

  it('keeps one role vocabulary across the entity, the guard and the matrix', () => {
    expect(HUMAN_ROLES).toEqual([...ENTITY_HUMAN_ROLES]);
    expect(HUMAN_ROLES).not.toContain('SYSTEM');
    for (const staffRole of STAFF_ROLES) {
      expect(HUMAN_ROLES).toContain(staffRole);
    }
    expect(HUMAN_ROLES).toEqual(
      expect.arrayContaining(['CUSTOMER', 'AGENT', 'ADMIN', 'SUPPORT', 'AUDITOR']),
    );
  });

  it('normalizes the public prefix, query string and trailing slash', () => {
    expect(normalizePath('/api/v1/payments?limit=5')).toBe('/payments');
    expect(normalizePath('/api/v1/payments/')).toBe('/payments');
    expect(normalizePath('/payments')).toBe('/payments');
    expect(normalizePath('/api/v1')).toBe('/');
    expect(normalizePath('/api/v1/health/ready')).toBe('/health/ready');
  });

  it('resolves a concrete path to the templated rule', () => {
    expect(policyFor('GET', '/api/v1/wallets/abc-123')?.path).toBe('/wallets/{walletId}');
    expect(policyFor('POST', '/api/v1/billers/b-1/services/s-1/inquiries')?.path).toBe(
      '/billers/{billerId}/services/{serviceId}/inquiries',
    );
    expect(policyFor('GET', '/api/v1/nothing/here')).toBeUndefined();
    expect(policyFor('DELETE', '/api/v1/payments')).toBeUndefined();
  });

  it('publishes only the probes, login surface and the biller webhook without auth', () => {
    for (const path of PUBLIC_HEALTH_PATHS) {
      expect(isPublicHealthPath(path)).toBe(true);
      expect(isPublicHealthPath(`/api/v1${path}`)).toBe(true);
    }
    expect(isPublicHealthPath('/api/v1/payments')).toBe(false);

    const publicRules = ROUTE_POLICY.filter((rule) => rule.access === 'public').map((rule) =>
      key(rule.method, rule.path),
    );
    expect(publicRules.sort()).toEqual(
      [
        'POST /auth/login',
        'POST /auth/otp/verify',
        'POST /auth/token/refresh',
        'POST /customers',
        'POST /webhooks/topupnet',
      ].sort(),
    );
  });
});
