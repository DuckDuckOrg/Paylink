import { resolve } from 'node:path';

/**
 * Env-file precedence, first file wins. Run a service from its own package
 * directory (or let Compose set env vars) so its `.env` is service-local.
 */
export function environmentFiles(): string[] {
  const cwd = resolve(process.cwd());
  const nodeEnv = process.env.NODE_ENV ?? 'development';

  return [
    resolve(cwd, `.env.${nodeEnv}.local`),
    resolve(cwd, '.env.local'),
    resolve(cwd, `.env.${nodeEnv}`),
    resolve(cwd, '.env'),
    // Running from backend/apps/<service> still picks up backend/.env.
    resolve(cwd, '../../.env'),
  ];
}
