import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../..');
const repositoryRoot = join(root, '..');
// Read text with LF so assertions behave the same on Windows checkouts (CRLF).
const read = (path: string) =>
  readFileSync(join(repositoryRoot, path), 'utf8').replace(/\r\n/g, '\n');

const requirements = read('docs/requirements.md');
const endpoints = read('docs/api/api-endpoints.md');
const openapi = read('docs/api/openapi.yaml');
const stateDiagram = read('docs/design/state.puml');
const s3Schema = read('backend/apps/s3-payment-orchestration/prisma/schema.prisma');

const API_FILES = ['docs/api/api-endpoints.md', 'docs/api/openapi.yaml'];

const transitionIds = (text: string): string[] =>
  [...new Set([...text.matchAll(/\bT(\d+)\b/g)].map((match) => `T${match[1]}`))].sort(
    (a, b) => Number(a.slice(1)) - Number(b.slice(1)),
  );

/** Payment state names from the Section 2.5 table, normalized to Prisma names. */
const documentedStates = (): string[] =>
  [...requirements.matchAll(/^\| `([A-Za-z]+)`\s+\|/gm)]
    .map((match) => match[1].toUpperCase())
    .filter((name) => s3Schema.includes(`  ${name}\n`));

const prismaStates = (): string[] => {
  const block = s3Schema.match(/enum PaymentState \{([^}]*)\}/);
  return block
    ? block[1]
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('@@'))
    : [];
};

/** Counts table pipes while ignoring escaped ones inside a cell. */
const pipes = (line: string) => line.replace(/\\\|/g, '').split('|').length - 1;

const malformedTableRows = (path: string, text: string): string[] => {
  const problems: string[] = [];
  const lines = text.split('\n');
  let inFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trimStart().startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !lines[i].startsWith('|')) {
      continue;
    }
    const separator = lines[i + 1] ?? '';
    const isHeader =
      separator.startsWith('|') && /^[\s|:-]+$/.test(separator) && separator.includes('-');
    if (!isHeader) {
      continue;
    }

    const expected = pipes(lines[i]);
    for (let j = i + 2; j < lines.length && lines[j].startsWith('|'); j += 1) {
      if (pipes(lines[j]) !== expected) {
        problems.push(`${path}:${j + 1} has ${pipes(lines[j])} pipes, header has ${expected}`);
      }
    }
    i += 1;
  }
  return problems;
};

describe('cross-document consistency', () => {
  it('keeps the payment states in requirements, Prisma and the state diagram equal', () => {
    const documented = documentedStates();
    const prisma = prismaStates();

    expect(documented.length).toBeGreaterThanOrEqual(10);
    expect([...documented].sort()).toEqual([...prisma].sort());
    const diagramStates = [...stateDiagram.matchAll(/state "[^"]+" as (\w+)/g)].map((match) =>
      match[1].toUpperCase(),
    );
    for (const state of documented) {
      expect(diagramStates).toContain(state);
    }
  });

  it('keeps the transition table and the state diagram on the same T ids', () => {
    expect(transitionIds(requirements)).toEqual(transitionIds(stateDiagram));
    expect(transitionIds(requirements)).not.toContain('T16');
    expect(transitionIds(requirements)).toContain('T19');
  });

  it.each(API_FILES)('%s scopes idempotency by actor_type', (path) => {
    const text = read(path);

    expect(text).toMatch(/actor_type[^)]*endpoint/);
    expect(text).not.toMatch(/\(actor_id, endpoint/);
  });

  it('documents the T19 event in the API enum and the class diagram', () => {
    expect(openapi).toContain('DISPATCH_ABORTED');
    expect(read('docs/design/class/s3-payment-processing.puml')).toContain('DISPATCH_ABORTED');
  });

  it('has no stale refund owner or shared daily-total code', () => {
    const files = [
      'docs/requirements.md',
      'docs/api/api-endpoints.md',
      'docs/architecture/diagrams-and-design.md',
      'backend/apps/s3-payment-orchestration/prisma/schema.prisma',
      'backend/apps/s4-fraud-risk/prisma/schema.prisma',
    ].map(read);

    for (const text of files) {
      expect(text).not.toMatch(/REFUND_OWNER|refundOwner/);
      expect(text).not.toMatch(/getDailyTotal\b|DailyTotalPort/);
    }
  });

  it('has one webhook secret source', () => {
    const files = ['docker/docker-compose.yml', 'backend/.env.example', 'docs/deployment.md']
      .map(read)
      .join('\n')
      .concat(read('backend/platform/src/config/configuration.ts'));

    expect(files).not.toContain('TOPUPNET_WEBHOOK_SECRET');
    expect(files).not.toContain('topUpNetWebhookSecret');
  });

  it('does not claim one transaction across services for a refund approval', () => {
    const section = endpoints.slice(
      endpoints.indexOf('#### 16. `POST /refunds/{refundRequestId}/approve`'),
      endpoints.indexOf('#### 17.'),
    );

    expect(section.length).toBeGreaterThan(0);
    expect(section).not.toMatch(/one commit|single commit|one transaction across/i);
    expect(section).toMatch(/saga step/);
  });

  it('keeps support-only and audit-only reads out of admin and auditor rows', () => {
    const rows = endpoints.split('\n').filter((line) => /^\| \d+/.test(line));

    for (const row of rows) {
      if (row.includes('/audit-records') || row.includes('/reconciliation/')) {
        expect(row).not.toMatch(/\bADMIN\b/);
      }
      if (/\/payments|\/wallets/.test(row)) {
        expect(row).not.toMatch(/\bAUDITOR\b/);
      }
      if (row.includes('/refunds`')) {
        expect(row).not.toMatch(/\bSUPPORT\b/);
        expect(row).toMatch(/\|\s*req\s*\|/);
      }
    }
  });

  it('never calls Redis a message queue', () => {
    const lines = ['docs/engineering-handbook.md', 'docs/architecture/diagrams-and-design.md']
      .map(read)
      .join('\n')
      .split('\n');

    for (const line of lines) {
      if (/Redis/.test(line)) {
        expect(line).not.toMatch(/(as|is) an? message queue/i);
      }
    }
  });

  it('closes a Failed payment by hold release, not by a refund window', () => {
    const closed = requirements.split('\n').find((line) => line.includes('| **Closed**'));

    expect(closed).toBeDefined();
    expect(closed).toMatch(/Failed.*hold release/i);
    expect(closed).not.toMatch(/Completed` or `Failed.*refund eligibility/i);
  });

  it('does not require bearer auth to refresh a token', () => {
    const refresh = openapi.slice(
      openapi.indexOf('/auth/token/refresh:'),
      openapi.indexOf('/auth/logout:'),
    );

    expect(refresh).toContain('security: []');
  });

  it('keeps the money saga step names in the sequence diagrams', () => {
    const definitions = read(
      'backend/apps/s3-payment-orchestration/src/payments/payment-saga-definitions.ts',
    );
    const diagrams =
      read('docs/design/seq-saga-payment-steps.puml') +
      read('docs/design/seq-refund-completed-payment.puml');
    const steps = [...definitions.matchAll(/step: '([a-z_]+)'/g)].map((match) => match[1]);

    expect(steps.length).toBeGreaterThanOrEqual(4);
    for (const step of steps) {
      expect(diagrams).toContain(step);
    }
  });

  it('has well-formed markdown tables', () => {
    const documents = [
      'docs/requirements.md',
      'docs/api/api-endpoints.md',
      'docs/architecture/diagrams-and-design.md',
      'docs/design/class/design-patterns.md',
      'docs/engineering-handbook.md',
      'docs/deployment.md',
    ];

    const problems = documents.flatMap((path) => malformedTableRows(path, read(path)));
    expect(problems).toEqual([]);
  });
});
