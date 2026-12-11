import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../..');
const services = [
  ['s1-access-security', 's1_access'],
  ['s2-account-ledger', 's2_account'],
  ['s3-payment-orchestration', 's3_payment'],
  ['s4-fraud-risk', 's4_fraud'],
  ['s5-biller-integration', 's5_biller'],
  ['s6-notification', 's6_notification'],
  ['s7-reconciliation', 's7_recon'],
] as const;

/** Tables each owning schema must declare, from the consistency plan. */
const primitives: Record<(typeof services)[number][0], string[]> = {
  's1-access-security': [],
  's2-account-ledger': [
    'outbox_event',
    'idempotency_record',
    'processed_event',
    'archive_manifest',
  ],
  's3-payment-orchestration': [
    'outbox_event',
    'idempotency_record',
    'saga_instance',
    'saga_step',
    'processed_event',
    'archive_manifest',
  ],
  's4-fraud-risk': ['outbox_event', 'idempotency_record', 'velocity_block'],
  's5-biller-integration': ['outbox_event', 'idempotency_record', 'archive_manifest'],
  's6-notification': ['outbox_event', 'processed_event', 'archive_manifest'],
  's7-reconciliation': ['processed_event', 'archive_manifest', 'recon_projection'],
};

function migrationsSql(app: string): string {
  const dir = join(root, 'apps', app, 'prisma/migrations');
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => readFileSync(join(dir, entry.name, 'migration.sql'), 'utf8'))
    .join('\n');
}

describe('per-service Prisma schema contract', () => {
  it.each(services)('%s owns only its %s schema', (app, schema) => {
    const text = readFileSync(join(root, 'apps', app, 'prisma/schema.prisma'), 'utf8');
    const declarations = [...text.matchAll(/^(model|enum) (\w+) \{/gm)].map(([, kind, name]) => ({
      kind,
      name,
    }));

    expect(declarations.length).toBeGreaterThan(0);
    expect(text).toContain(`schemas  = ["public", "${schema}"]`);
    expect(
      text.match(/@@schema\("([^"]+)"\)/g)?.every((line) => line === `@@schema("${schema}")`),
    ).toBe(true);
  });

  it.each(services)('%s migrates every consistency primitive it declares', (app, schema) => {
    const text = readFileSync(join(root, 'apps', app, 'prisma/schema.prisma'), 'utf8');
    const sql = migrationsSql(app);

    for (const table of primitives[app]) {
      expect(text).toContain(`@@map("${table}")`);
      expect(sql).toContain(`CREATE TABLE "${schema}"."${table}"`);
    }
  });

  it('gives every migration a database-unique name', () => {
    const names = services.flatMap(([app]) =>
      readdirSync(join(root, 'apps', app, 'prisma/migrations')).filter(
        (entry) => !entry.endsWith('.toml'),
      ),
    );

    expect(new Set(names).size).toBe(names.length);
  });

  it.each(services.filter(([app]) => primitives[app].includes('idempotency_record')))(
    '%s claims a duplicate request by a unique scoped key',
    (app) => {
      const text = readFileSync(join(root, 'apps', app, 'prisma/schema.prisma'), 'utf8');
      const model = text.match(/model IdempotencyRecord \{[\s\S]*?^\}/m)?.[0] ?? '';

      expect(model).toContain('@@unique([actorType, actorId, endpoint, idempotencyKey])');
      expect(model).toContain('retentionUntil');
    },
  );

  it('keeps Better Auth identity tables in s1_access', () => {
    const schema = readFileSync(join(root, 'apps/s1-access-security/prisma/schema.prisma'), 'utf8');

    for (const model of ['User', 'Session', 'Account', 'Verification', 'TwoFactor']) {
      expect(schema).toMatch(new RegExp(`model ${model} \\{[\\s\\S]*?@@schema\\("s1_access"\\)`));
    }
  });
});
