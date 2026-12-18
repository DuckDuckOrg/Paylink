#!/usr/bin/env node
/**
 * Seeds a local ADMIN identity into S1 (Better Auth) and S2 (staff_user).
 *
 * Reads ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD from the environment
 * (or backend/.env). Does not commit credentials. Role on staff_user is set
 * only on insert; later role changes must use apply_staff_role_change.
 */
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const envPath = resolve(root, 'backend/.env');

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const i = trimmed.indexOf('=');
    if (i < 0) continue;
    const key = trimmed.slice(0, i);
    const value = trimmed.slice(i + 1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(envPath);

const email = (process.env.ADMIN_BOOTSTRAP_EMAIL || 'admin@paylink.local').trim().toLowerCase();
const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;
const databaseUrl =
  process.env.DATABASE_URL || 'postgresql://paylink:paylink@localhost:5432/paylink';

if (!password || password.length < 12) {
  console.error('ADMIN_BOOTSTRAP_PASSWORD must be set (min 12 chars).');
  process.exit(1);
}

const require = createRequire(resolve(root, 'backend/apps/s1-access-security/package.json'));
const { hashPassword } = await import(require.resolve('better-auth/crypto'));

const fullName = 'PayLink Admin';
const passwordHash = await hashPassword(password);
const userId = randomUUID();
const accountId = randomUUID();
const now = new Date().toISOString().replace('T', ' ').replace('Z', '');

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const psql = (sql) =>
  execFileSync('psql', [databaseUrl, '-v', 'ON_ERROR_STOP=1', '-c', sql], {
    encoding: 'utf8',
  });
const scalar = (sql) =>
  execFileSync('psql', [databaseUrl, '-tAc', sql], { encoding: 'utf8' }).trim();

const existing = scalar(`SELECT id FROM s1_access."user" WHERE email = ${q(email)}`);
let actorId = existing;

if (!actorId) {
  actorId = userId;
  psql(`INSERT INTO s1_access."user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role, banned, "twoFactorEnabled")
        VALUES (${q(actorId)}, ${q(fullName)}, ${q(email)}, true, ${q(now)}::timestamp, ${q(now)}::timestamp, 'ADMIN', false, false);`);
  psql(`INSERT INTO s1_access.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
        VALUES (${q(accountId)}, ${q(accountId)}, 'credential', ${q(actorId)}, ${q(passwordHash)}, ${q(now)}::timestamp, ${q(now)}::timestamp);`);
  console.log('created s1 admin', actorId);
} else {
  psql(`UPDATE s1_access."user" SET role = 'ADMIN', name = ${q(fullName)}, "updatedAt" = ${q(now)}::timestamp WHERE id = ${q(actorId)};`);
  const acct = scalar(
    `SELECT id FROM s1_access.account WHERE "userId" = ${q(actorId)} AND "providerId" = 'credential'`,
  );
  if (acct) {
    psql(
      `UPDATE s1_access.account SET password = ${q(passwordHash)}, "updatedAt" = ${q(now)}::timestamp WHERE id = ${q(acct)};`,
    );
  } else {
    psql(`INSERT INTO s1_access.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
          VALUES (${q(accountId)}, ${q(accountId)}, 'credential', ${q(actorId)}, ${q(passwordHash)}, ${q(now)}::timestamp, ${q(now)}::timestamp);`);
  }
  console.log('updated s1 admin', actorId);
}

const staff = scalar(
  `SELECT staff_id::text FROM s2_account.staff_user WHERE email = ${q(email)} OR staff_id = ${q(actorId)}::uuid LIMIT 1`,
);
if (!staff) {
  psql(`INSERT INTO s2_account.staff_user (staff_id, email, full_name, role, account_status, created_at)
        VALUES (${q(actorId)}::uuid, ${q(email)}, ${q(fullName)}, 'ADMIN', 'ACTIVE', ${q(now)}::timestamp);`);
  console.log('created s2 staff_user', actorId);
} else {
  console.log('s2 staff_user already present', staff);
}

console.log(`ADMIN_SEEDED email=${email} actorId=${actorId}`);
