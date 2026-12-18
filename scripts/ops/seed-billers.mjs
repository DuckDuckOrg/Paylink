#!/usr/bin/env node
/**
 * Seeds the four demo billers into the S5 catalog so the UI has them by
 * default: ElectroCo, AquaCo, TopUpNet and NetCo, each with one service and
 * its required input field. Idempotent: re-running updates the same rows.
 *
 * Local/demo bootstrap only. A real environment configures the catalog through
 * the admin API, not this script.
 */
import { readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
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

const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const scalar = (sql) =>
  execFileSync('psql', [databaseUrl, '-tAc', sql], { encoding: 'utf8' })
    .split('\n')[0]
    .trim();
const psql = (sql) =>
  execFileSync('psql', [databaseUrl, '-v', 'ON_ERROR_STOP=1', '-c', sql], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const billers = [
  {
    code: 'ELECTROCO',
    name: 'ElectroCo',
    protocol: 'REST_JSON',
    adapterKey: 'electroco',
    timeoutMs: 10000,
    settlementCycle: 'REAL_TIME',
    services: [
      {
        code: 'ELECTRICITY',
        name: 'Electricity bill',
        fields: [
          {
            fieldName: 'meterNumber',
            dataType: 'STRING',
            required: true,
            validationRegex: '^ELC-[0-9]{5}$',
            displayOrder: 1,
          },
        ],
      },
    ],
  },
  {
    code: 'AQUACO',
    name: 'AquaCo',
    protocol: 'SOAP_XML',
    adapterKey: 'aquaco',
    timeoutMs: 10000,
    settlementCycle: 'REAL_TIME',
    services: [
      {
        code: 'WATER',
        name: 'Water bill',
        fields: [
          {
            fieldName: 'accountNumber',
            dataType: 'STRING',
            required: true,
            validationRegex: '^AQ-[0-9]{5}$',
            displayOrder: 1,
          },
        ],
      },
    ],
  },
  {
    code: 'TOPUPNET',
    name: 'TopUpNet',
    protocol: 'ASYNC_REST',
    adapterKey: 'topupnet',
    timeoutMs: 10000,
    settlementCycle: 'REAL_TIME',
    services: [
      {
        code: 'MOBILE_TOPUP',
        name: 'Mobile top-up',
        fields: [
          {
            fieldName: 'phoneNumber',
            dataType: 'PHONE',
            required: true,
            validationRegex: '^01[0-9]{9}$',
            displayOrder: 1,
          },
        ],
      },
    ],
  },
  {
    code: 'NETCO',
    name: 'NetCo',
    protocol: 'CSV_BATCH',
    adapterKey: 'netco',
    timeoutMs: 30000,
    settlementCycle: 'BATCH',
    services: [
      {
        code: 'INTERNET',
        name: 'Internet bill',
        fields: [
          {
            fieldName: 'accountNumber',
            dataType: 'STRING',
            required: true,
            validationRegex: '^NC-[0-9]{6}$',
            displayOrder: 1,
          },
        ],
      },
    ],
  },
];

for (const biller of billers) {
  const billerId = scalar(`
    INSERT INTO s5_biller.biller (biller_id, code, name, protocol, adapter_key, enabled, timeout_ms, settlement_cycle, updated_at)
    VALUES (${q(randomUUID())}::uuid, ${q(biller.code)}, ${q(biller.name)}, ${q(biller.protocol)}, ${q(biller.adapterKey)}, true, ${biller.timeoutMs}, ${q(biller.settlementCycle)}, now())
    ON CONFLICT (code) DO UPDATE
      SET name = EXCLUDED.name,
          protocol = EXCLUDED.protocol,
          adapter_key = EXCLUDED.adapter_key,
          enabled = true,
          timeout_ms = EXCLUDED.timeout_ms,
          settlement_cycle = EXCLUDED.settlement_cycle,
          updated_at = now()
    RETURNING biller_id;`);

  for (const service of biller.services) {
    const serviceId = scalar(`
      INSERT INTO s5_biller.biller_service (service_id, biller_id, code, name, enabled)
      VALUES (${q(randomUUID())}::uuid, ${q(billerId)}::uuid, ${q(service.code)}, ${q(service.name)}, true)
      ON CONFLICT (biller_id, code) DO UPDATE
        SET name = EXCLUDED.name, enabled = true
      RETURNING service_id;`);

    for (const field of service.fields) {
      psql(`
        INSERT INTO s5_biller.service_input_field (field_id, service_id, field_name, data_type, required, validation_regex, display_order)
        VALUES (${q(randomUUID())}::uuid, ${q(serviceId)}::uuid, ${q(field.fieldName)}, ${q(field.dataType)}, ${field.required}, ${q(field.validationRegex)}, ${field.displayOrder})
        ON CONFLICT (service_id, field_name) DO UPDATE
          SET data_type = EXCLUDED.data_type,
              required = EXCLUDED.required,
              validation_regex = EXCLUDED.validation_regex,
              display_order = EXCLUDED.display_order;`);
    }
    console.log(`${biller.code} ${service.code} serviceId=${serviceId}`);
  }
  console.log(`${biller.code} billerId=${billerId}`);
}
