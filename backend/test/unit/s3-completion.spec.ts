import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../..');
const repositoryRoot = join(root, '..');
const appDir = join(root, 'apps/s3-payment-orchestration');

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });

const read = (path: string) => readFileSync(path, 'utf8');
const sourceFiles = walk(join(appDir, 'src')).filter((file) => file.endsWith('.ts'));

/**
 * The S3 completion boundary: a machine-checked claim that every S3-owned piece
 * is implemented and that the residual non-S3 gaps are named, not hidden.
 */
describe('S3 completion audit', () => {
  it('S3 - no source file throws NotImplementedException', () => {
    const offenders = sourceFiles
      .filter((file) => /NotImplementedException|notImplemented\(/.test(read(file)))
      .map((file) => file.slice(root.length + 1));

    expect(offenders).toEqual([]);
  });

  it('S3 - every SPEC id has an implemented row with an existing test path', () => {
    const spec = read(join(appDir, 'SPEC.md'));
    const rows = [
      ...spec.matchAll(
        /^\|\s*(S3-[A-Z]+-\d+)\s*\|[^|]*\|[^|]*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|$/gm,
      ),
    ].map((match) => ({ id: match[1], testFile: match[2].trim(), status: match[3].trim() }));

    expect(rows).toHaveLength(14);
    for (const row of rows) {
      expect(row.status).toBe('implemented');
      expect(row.testFile).not.toBe('-');
      expect(existsSync(join(repositoryRoot, row.testFile))).toBe(true);
      expect(read(join(repositoryRoot, row.testFile))).toContain(row.id);
    }
  });

  it('S3 - every worker has a unit test and a timer that unrefs', () => {
    const workers = sourceFiles.filter((file) => basename(file).endsWith('.worker.ts'));
    const tests: Record<string, { file: string; className: string }> = {
      'outbox-relay-worker.worker.ts': {
        file: 'backend/test/unit/s3-outbox-relay.spec.ts',
        className: 'OutboxRelayWorker',
      },
      'refund-recovery.worker.ts': {
        file: 'backend/test/unit/refund-recovery.spec.ts',
        className: 'RefundRecoveryWorker',
      },
      'unknown-resolver-worker.worker.ts': {
        file: 'backend/test/unit/s3-requery.spec.ts',
        className: 'UnknownResolverWorker',
      },
    };

    expect(workers).toHaveLength(Object.keys(tests).length);
    for (const worker of workers) {
      const entry = tests[basename(worker)];
      expect(entry).toBeDefined();
      expect(read(join(repositoryRoot, entry.file))).toContain(entry.className);
      const source = read(worker);
      expect(source).toContain('setInterval');
      expect(source).toContain('unref()');
      expect(source).toContain('clearInterval');
    }
  });

  it('S3 - the residual completion register names an owner for every non-S3 gap', () => {
    const spec = read(join(appDir, 'SPEC.md'));
    const section = spec.slice(spec.indexOf('## Completion boundary'));
    expect(section).not.toBe('');

    const rows = section
      .split('\n')
      .filter(
        (line) => line.startsWith('| ') && !line.startsWith('| Gap') && !line.startsWith('| ---'),
      );
    expect(rows.length).toBeGreaterThanOrEqual(8);

    for (const row of rows) {
      const cells = row.split('|').map((cell) => cell.trim());
      expect(cells[1]).not.toBe('');
      expect(cells[2]).toMatch(/^(F5|S2|S4|S5|S6|S7|H2|deployment|unassigned)/);
      expect(cells[3].length).toBeGreaterThan(10);
    }

    for (const gap of [
      'S2 ledger HTTP adapter',
      'S2 refund credit',
      'TopUpNet callback consumer',
      'NetCo batch result',
      'S6 consumer',
      'Production Kafka topics',
    ]) {
      expect(section).toContain(gap);
    }
  });
});
