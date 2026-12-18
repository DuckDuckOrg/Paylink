import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const backendDir = fileURLToPath(new URL('../../', import.meta.url));
const appDir = fileURLToPath(new URL('../../apps/s1-access-security/', import.meta.url));

// CI boots compiled output. TestingModule does not run Nest's export scanner,
// so this check compiles and boots the real production module graph.
const bootCompiledApp = `
(async () => {
  try {
    const { NestFactory } = require('@nestjs/core');
    const { AppModule } = require('./dist/app.module.js');
    const app = await NestFactory.create(AppModule, { bodyParser: false, logger: ['error'] });
    await app.close();
  } catch (error) {
    require('node:fs').writeSync(2, error.name + ': ' + error.message + '\\n');
    process.exitCode = 1;
  }
})();
`;

describe('S1-RBAC-01 - S1 application graph boots with one authorization gate', () => {
  it('S1-RBAC-01 - S1 application graph boots with one authorization gate', () => {
    execFileSync('npm', ['--prefix', appDir, 'run', 'build'], {
      cwd: backendDir,
      encoding: 'utf8',
    });

    // Under --maxWorkers>1 this boot competes with other suites; 20s was
    // flaky (spawnSync status null = timeout). Keep headroom for CI load.
    const result = spawnSync(process.execPath, ['-e', bootCompiledApp], {
      cwd: appDir,
      encoding: 'utf8',
      timeout: 90_000,
      env: {
        ...process.env,
        // CI can define these as empty strings; `??=` in test/setup.ts would
        // keep the empty value and config validation would abort the boot.
        BETTER_AUTH_SECRET:
          process.env.BETTER_AUTH_SECRET || 'test-secret-that-is-at-least-32-chars',
        DATABASE_URL:
          process.env.DATABASE_URL || 'postgresql://test:test@127.0.0.1:5432/test?schema=public',
      },
    });

    expect({
      status: result.status,
      signal: result.signal,
      error: result.error?.message,
      output: result.stdout + result.stderr,
    }).toEqual({
      status: 0,
      signal: null,
      error: undefined,
      output: '',
    });
  }, 120_000);
});
