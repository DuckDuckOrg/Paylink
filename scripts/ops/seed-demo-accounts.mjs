#!/usr/bin/env node
/**
 * Seeds local demo identities with known passwords for a walkthrough video.
 *
 * Passwords come from the environment, never from this file:
 *   DEMO_ADMIN_PASSWORD, DEMO_SUPPORT_PASSWORD,
 *   DEMO_AGENT_PASSWORD, DEMO_CUSTOMER_PASSWORD
 *
 * An unset password skips that account. Existing S1 identities are updated by
 * email; a fresh id is generated otherwise. This is a local bootstrap, like
 * seed-admin.mjs: role changes afterwards must use apply_staff_role_change.
 */
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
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
    if (process.env[key] === undefined) process.env[key] = trimmed.slice(i + 1);
  }
}

loadEnvFile(envPath);

const databaseUrl =
  process.env.DATABASE_URL || 'postgresql://paylink:paylink@localhost:5432/paylink';
const require = createRequire(resolve(root, 'backend/apps/s1-access-security/package.json'));
const { hashPassword } = await import(require.resolve('better-auth/crypto'));

const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const psql = (sql) =>
  execFileSync('psql', [databaseUrl, '-v', 'ON_ERROR_STOP=1', '-c', sql], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const scalar = (sql) =>
  execFileSync('psql', [databaseUrl, '-tAc', sql], { encoding: 'utf8' }).trim();

const now = new Date().toISOString().replace('T', ' ').replace('Z', '');

const accounts = [
  {
    role: 'ADMIN',
    email: 'admin@paylink.local',
    name: 'PayLink Admin',
    password: process.env.DEMO_ADMIN_PASSWORD,
    staffRole: 'ADMIN',
  },
  {
    role: 'SUPPORT',
    email: 'support@paylink.local',
    name: 'PayLink Support',
    password: process.env.DEMO_SUPPORT_PASSWORD,
    staffRole: 'SUPPORT',
  },
  {
    role: 'AGENT',
    email: 'agent@paylink.local',
    name: 'PayLink Agent',
    phone: '01090000002',
    terminalId: 'DEMO-AGENT-1',
    password: process.env.DEMO_AGENT_PASSWORD,
  },
  {
    role: 'CUSTOMER',
    email: 'customer@paylink.local',
    name: 'PayLink Customer',
    phone: '01090000001',
    password: process.env.DEMO_CUSTOMER_PASSWORD,
  },
];

/** S1 identity: one Better Auth user and one credential account. */
async function upsertIdentity(account) {
  const passwordHash = await hashPassword(account.password);
  const existing = scalar(
    `SELECT id FROM s1_access."user" WHERE email = ${q(account.email)} LIMIT 1`,
  );
  const actorId = existing || randomUUID();
  const storedRole = account.role === 'CUSTOMER' ? 'user' : account.role;

  if (!existing) {
    psql(`INSERT INTO s1_access."user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role, banned, "twoFactorEnabled")
          VALUES (${q(actorId)}, ${q(account.name)}, ${q(account.email)}, true, ${q(now)}::timestamp, ${q(now)}::timestamp, ${q(storedRole)}, false, false);`);
  } else {
    psql(`UPDATE s1_access."user"
          SET name = ${q(account.name)}, role = ${q(storedRole)}, banned = false, "updatedAt" = ${q(now)}::timestamp
          WHERE id = ${q(actorId)};`);
  }

  const credential = scalar(
    `SELECT id FROM s1_access.account WHERE "userId" = ${q(actorId)} AND "providerId" = 'credential' LIMIT 1`,
  );
  if (credential) {
    psql(`UPDATE s1_access.account SET password = ${q(passwordHash)}, "updatedAt" = ${q(now)}::timestamp WHERE id = ${q(credential)};`);
  } else {
    const accountId = randomUUID();
    psql(`INSERT INTO s1_access.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
          VALUES (${q(accountId)}, ${q(accountId)}, 'credential', ${q(actorId)}, ${q(passwordHash)}, ${q(now)}::timestamp, ${q(now)}::timestamp);`);
  }

  return actorId;
}

function ensureStaff(actorId, account) {
  const existing = scalar(
    `SELECT staff_id::text FROM s2_account.staff_user WHERE email = ${q(account.email)} LIMIT 1`,
  );
  if (existing && existing !== actorId) {
    throw new Error(`staff_user ${account.email} already has id ${existing}, expected ${actorId}`);
  }
  if (existing) {
    psql(`UPDATE s2_account.staff_user SET role = ${q(account.staffRole)}, account_status = 'ACTIVE' WHERE staff_id = ${q(actorId)}::uuid;`);
    return;
  }
  psql(`INSERT INTO s2_account.staff_user (staff_id, email, full_name, role, account_status, created_at)
        VALUES (${q(actorId)}::uuid, ${q(account.email)}, ${q(account.name)}, ${q(account.staffRole)}, 'ACTIVE', ${q(now)}::timestamp);`);
}

/** Agent float wallet plus its ledger account and empty projection. */
function ensureAgent(actorId, account) {
  const existing = scalar(
    `SELECT agent_id::text FROM s2_account.agent WHERE terminal_id = ${q(account.terminalId)} LIMIT 1`,
  );
  if (existing && existing !== actorId) {
    throw new Error(`agent ${account.terminalId} already has id ${existing}, expected ${actorId}`);
  }
  if (!existing) {
    psql(`INSERT INTO s2_account.agent (agent_id, terminal_id, business_name, phone, account_status)
          VALUES (${q(actorId)}::uuid, ${q(account.terminalId)}, ${q(account.name)}, ${q(account.phone)}, 'ACTIVE');`);
  }

  const walletId = scalar(
    `SELECT wallet_id::text FROM s2_account.wallet WHERE agent_id = ${q(actorId)}::uuid LIMIT 1`,
  ) || randomUUID();
  const hasWallet = scalar(
    `SELECT count(*) FROM s2_account.wallet WHERE wallet_id = ${q(walletId)}::uuid`,
  );
  if (hasWallet === '0') {
    psql(`INSERT INTO s2_account.wallet (wallet_id, agent_id, wallet_type, currency, account_status)
          VALUES (${q(walletId)}::uuid, ${q(actorId)}::uuid, 'AGENT_FLOAT', 'EGP', 'ACTIVE');`);
    psql(`INSERT INTO s2_account.ledger_account (ledger_account_id, account_code, account_type, wallet_id, currency, account_status)
          VALUES (${q(randomUUID())}::uuid, ${q(`AG-${walletId.replace(/-/g, '')}`)}, 'AGENT_FLOAT', ${q(walletId)}::uuid, 'EGP', 'ACTIVE');`);
    psql(`INSERT INTO s2_account.wallet_balance_projection (wallet_id, available_egp, held_egp, source_position, rebuilt_at)
          VALUES (${q(walletId)}::uuid, 0.00, 0.00, 0, ${q(now)}::timestamp);`);
  }
  return walletId;
}

/** Customer wallet. The national-id hash is a demo value, not the production keyed HMAC. */
function ensureCustomer(actorId, account) {
  const existing = scalar(
    `SELECT customer_id::text FROM s2_account.customer WHERE phone = ${q(account.phone)} LIMIT 1`,
  );
  if (existing && existing !== actorId) {
    throw new Error(`customer ${account.phone} already has id ${existing}, expected ${actorId}`);
  }
  if (!existing) {
    const nationalIdHash = createHash('sha256').update(`demo:${account.phone}`).digest('hex');
    psql(`INSERT INTO s2_account.customer (customer_id, phone, full_name, national_id_hash, verification_tier, account_status, updated_at)
          VALUES (${q(actorId)}::uuid, ${q(account.phone)}, ${q(account.name)}, ${q(nationalIdHash)}, 'BASIC', 'ACTIVE', ${q(now)}::timestamp);`);
  }

  const walletId = scalar(
    `SELECT wallet_id::text FROM s2_account.wallet WHERE customer_id = ${q(actorId)}::uuid LIMIT 1`,
  ) || randomUUID();
  const hasWallet = scalar(
    `SELECT count(*) FROM s2_account.wallet WHERE wallet_id = ${q(walletId)}::uuid`,
  );
  if (hasWallet === '0') {
    psql(`INSERT INTO s2_account.wallet (wallet_id, customer_id, wallet_type, currency, account_status)
          VALUES (${q(walletId)}::uuid, ${q(actorId)}::uuid, 'CUSTOMER_WALLET', 'EGP', 'ACTIVE');`);
    psql(`INSERT INTO s2_account.ledger_account (ledger_account_id, account_code, account_type, wallet_id, currency, account_status)
          VALUES (${q(randomUUID())}::uuid, ${q(`WL-${walletId.replace(/-/g, '')}`)}, 'CUSTOMER_WALLET', ${q(walletId)}::uuid, 'EGP', 'ACTIVE');`);
    psql(`INSERT INTO s2_account.wallet_balance_projection (wallet_id, available_egp, held_egp, source_position, rebuilt_at)
          VALUES (${q(walletId)}::uuid, 0.00, 0.00, 0, ${q(now)}::timestamp);`);
  }
  return walletId;
}

const seeded = [];
for (const account of accounts) {
  if (!account.password) {
    console.log(`skip ${account.email}: password not set`);
    continue;
  }
  if (account.password.length < 12) {
    throw new Error(`${account.email}: password must be at least 12 characters`);
  }

  const actorId = await upsertIdentity(account);
  let walletId = null;
  if (account.staffRole) ensureStaff(actorId, account);
  if (account.role === 'AGENT') walletId = ensureAgent(actorId, account);
  if (account.role === 'CUSTOMER') walletId = ensureCustomer(actorId, account);
  seeded.push({ email: account.email, role: account.role, actorId, walletId });
}

for (const row of seeded) {
  console.log(
    `${row.role} ${row.email} actorId=${row.actorId}${row.walletId ? ` walletId=${row.walletId}` : ''}`,
  );
}
