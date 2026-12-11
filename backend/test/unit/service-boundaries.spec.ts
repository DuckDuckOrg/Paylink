import { existsSync, readdirSync, readFileSync } from 'node:fs';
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

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });

describe('independent service boundaries', () => {
  it.each(services)('%s is self-contained for code, dependencies and deployment', (app) => {
    const dir = join(root, 'apps', app);

    expect(existsSync(join(dir, 'package.json'))).toBe(true);
    expect(existsSync(join(dir, 'Dockerfile'))).toBe(true);
    expect(existsSync(join(dir, 'src/main.ts'))).toBe(true);
    expect(existsSync(join(dir, 'prisma/schema.prisma'))).toBe(true);
    expect(existsSync(join(dir, 'prisma/migrations'))).toBe(true);

    // Nest feature modules, not one flat layer directory per concern.
    expect(walk(join(dir, 'src')).filter((f) => f.endsWith('.module.ts')).length).toBeGreaterThan(
      1,
    );
    for (const flat of ['entity', 'repository', 'port', 'application', 'api']) {
      expect(existsSync(join(dir, 'src', flat))).toBe(false);
    }

    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies['@paylink/platform']).toBe('file:../../platform');
    expect(pkg.dependencies.dotenv).toBeTruthy();
    expect(pkg.dependencies['@prisma/client']).toBeTruthy();
  });

  it('removes the shared subsystem runtime and Swarm deployment', () => {
    expect(existsSync(join(root, 'libs/subsystems'))).toBe(false);
    expect(existsSync(join(repositoryRoot, 'docker/docker-stack.yml'))).toBe(false);
    expect(existsSync(join(repositoryRoot, 'scripts/docker/deploy-swarm.sh'))).toBe(false);
  });

  it('defines Kafka in Compose and platform config without starting producers', () => {
    const compose = readFileSync(join(repositoryRoot, 'docker/docker-compose.yml'), 'utf8');
    const config = readFileSync(join(root, 'platform/src/config/configuration.ts'), 'utf8');

    expect(compose).toMatch(/^ {2}kafka:/m);
    expect(compose).toContain('KAFKA_BROKERS');
    expect(config).toContain('kafkaBrokers');
    expect(config).toContain('kafkaTopics');
  });
});
