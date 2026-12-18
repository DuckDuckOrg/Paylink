import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../..');
const repositoryRoot = join(root, '..');
const services = [
  's1-access-security',
  's2-account-ledger',
  's3-payment-orchestration',
  's4-fraud-risk',
  's5-biller-integration',
  's6-notification',
  's7-reconciliation',
];

interface Operation {
  service?: string;
  operationId?: string;
}

interface SpecRow {
  id: string;
  operationId: string;
  testFile: string;
  status: string;
}

function documentedOperations(): Operation[] {
  const openApi = readFileSync(join(repositoryRoot, 'docs/api/openapi.yaml'), 'utf8');
  const operations: Operation[] = [];
  let method: string | undefined;

  for (const line of openApi.split('\n')) {
    if (/^ {2}\/\S*:\s*$/.test(line)) {
      method = undefined;
      continue;
    }
    if (/^ {4}(get|post|put|patch|delete):\s*$/.test(line)) {
      method = line.trim();
      operations.push({});
      continue;
    }
    const service = line.match(/^ {6}x-service: (\S+)\s*$/);
    if (service && method) {
      operations[operations.length - 1].service = service[1];
    }
    const operationId = line.match(/^ {6}operationId: (\S+)\s*$/);
    if (operationId && method) {
      operations[operations.length - 1].operationId = operationId[1];
    }
  }

  return operations;
}

function specRows(service: string): SpecRow[] {
  const file = join(root, 'apps', service, 'SPEC.md');
  expect(existsSync(file)).toBe(true);

  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      const match = line.match(
        /^\|\s*(S\d-[A-Z]+-\d+)\s*\|\s*([^|]*?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/,
      );
      return match
        ? [
            {
              id: match[1],
              operationId: match[3].trim(),
              testFile: match[4].trim(),
              status: match[5].trim(),
            },
          ]
        : [];
    });
}

const operations = documentedOperations();

describe('SPEC traceability', () => {
  it('maps every OpenAPI operation to one SPEC id', () => {
    // The assignment baseline was 42; later slices added documented routes.
    expect(operations).toHaveLength(46);
    for (const operation of operations) {
      expect(operation.service).toBeDefined();
      expect(operation.operationId).toBeDefined();
    }
  });

  it.each(services)(
    '%s SPEC covers its operations with a test reference when implemented',
    (service) => {
      const prefix = service.slice(0, 2);
      const expected = operations
        .filter((operation) => operation.service === prefix)
        .map((operation) => operation.operationId)
        .sort();
      const rows = specRows(service);
      const ids = rows.map((row) => row.id);
      const operationIds = rows.map((row) => row.operationId).sort();

      expect(new Set(ids).size).toBe(ids.length);
      expect(operationIds).toEqual(expected);

      const spec = readFileSync(join(root, 'apps', service, 'SPEC.md'), 'utf8');
      for (const row of rows) {
        expect(row.status).toMatch(/^(stub|implemented)$/);
        expect(spec).toContain(`## ${row.id} `);

        if (row.status === 'implemented') {
          expect(row.testFile).not.toBe('-');
          const testFile = join(repositoryRoot, row.testFile);
          expect(existsSync(testFile)).toBe(true);
          expect(readFileSync(testFile, 'utf8')).toContain(row.id);
        }
      }
    },
  );

  it('references every SPEC id exactly once from ISSUES.md', () => {
    const issues = readFileSync(join(repositoryRoot, 'ISSUES.md'), 'utf8');
    const referenced = issues.match(/S\d-[A-Z]+-\d+/g) ?? [];
    const specIds = services.flatMap((service) =>
      (
        readFileSync(join(root, 'apps', service, 'SPEC.md'), 'utf8').match(
          /^## (S\d-[A-Z]+-\d+) /gm,
        ) ?? []
      ).map((line) => line.replace(/^## /, '').trim()),
    );

    expect(referenced.sort()).toEqual([...specIds].sort());
    for (const line of issues.split('\n').filter((line) => line.startsWith('- ['))) {
      expect(line).toMatch(/^- \[( |x)\] /);
    }
  });
});
