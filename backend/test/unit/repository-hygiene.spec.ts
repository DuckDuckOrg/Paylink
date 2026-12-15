import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../..');

const services = [
  's1-access-security',
  's2-account-ledger',
  's3-payment-orchestration',
  's4-fraud-risk',
  's5-biller-integration',
  's6-notification',
  's7-reconciliation',
];

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });

const relativeToBackend = (path: string) => relative(root, path).replaceAll('\\', '/');

/** Every `*.ts` file directly under a feature's `repositories/` folder. */
const repositoryFiles = (app?: string): string[] =>
  (app ? [app] : services).flatMap((service) =>
    walk(join(root, 'apps', service, 'src'))
      .filter((file) => file.endsWith('.ts') && basename(dirname(file)) === 'repositories')
      .map(relativeToBackend),
  );

const read = (path: string) => readFileSync(join(root, path), 'utf8');

/** Every `*.ts` file directly under a feature's `entities/` folder. */
const entityFiles = (): string[] =>
  services.flatMap((service) =>
    walk(join(root, 'apps', service, 'src'))
      .filter((file) => file.endsWith('.ts') && basename(dirname(file)) === 'entities')
      .map(relativeToBackend),
  );

/**
 * Static guard for the repository/entity conventions in AGENTS.md §Architecture.
 * The defects are type-level, so `ts-jest` with `isolatedModules` cannot fail on
 * them; reading the source is the only deterministic red.
 */
describe('repository hygiene', () => {
  it('F1 - repositories do not return unknown', () => {
    const offenders = repositoryFiles().filter((file) => /Promise<unknown>/.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it('F1 - repositories do not cast through Record', () => {
    const offenders = repositoryFiles().filter((file) => /as unknown as Record/.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it('F1 - S2 does not own a refund repository', () => {
    const offenders = repositoryFiles('s2-account-ledger').filter((file) =>
      /refundRequest|refund-request/i.test(read(file)),
    );
    expect(offenders).toEqual([]);
  });

  it('F1 - entities mirror Prisma models', () => {
    const offenders = entityFiles().filter((file) => {
      const text = read(file);
      return /id!: string/.test(text) || !text.includes("from '@prisma/client'");
    });
    expect(offenders).toEqual([]);
  });
});
