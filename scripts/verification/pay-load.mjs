#!/usr/bin/env node
/**
 * Pay-path load check: sustains N requests/second for a duration against
 * POST /api/v1/payments and reports latency percentiles.
 *
 * Usage:
 *   BASE_URL=http://localhost:3000 TOKEN=... QUOTE_ID=... \
 *   BILLER_FIELDS='[{"fieldName":"meter","value":"M-OK-350"}]' \
 *   RATE=100 DURATION_SECONDS=60 node scripts/verification/pay-load.mjs
 *
 * Every request uses a fresh Idempotency-Key so the path is exercised, not the
 * replay cache. Quotes are single-use; point QUOTE_ID at a batch biller or
 * pre-create enough quotes for a long run.
 */
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const TOKEN = process.env.TOKEN ?? '';
const QUOTE_ID = process.env.QUOTE_ID ?? '';
const BILLER_FIELDS = process.env.BILLER_FIELDS ?? '[]';
const CUSTOMER_ID = process.env.CUSTOMER_ID;
const RATE = Number(process.env.RATE ?? 100);
const DURATION_SECONDS = Number(process.env.DURATION_SECONDS ?? 60);

if (!TOKEN || !QUOTE_ID) {
  console.error('TOKEN and QUOTE_ID are required.');
  process.exit(1);
}

const latencies = [];
let ok = 0;
let failed = 0;
const startedAt = Date.now();
const deadline = startedAt + DURATION_SECONDS * 1000;
const intervalMs = 1000 / RATE;

const one = async () => {
  const start = performance.now();
  try {
    const response = await fetch(`${BASE_URL}/api/v1/payments`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN}`,
        'idempotency-key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        quoteId: QUOTE_ID,
        billerFields: JSON.parse(BILLER_FIELDS),
        ...(CUSTOMER_ID ? { customerId: CUSTOMER_ID } : {}),
      }),
    });
    latencies.push(performance.now() - start);
    if (response.ok) ok += 1;
    else failed += 1;
  } catch {
    latencies.push(performance.now() - start);
    failed += 1;
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

while (Date.now() < deadline) {
  const tick = Date.now();
  const pending = [];
  for (let i = 0; i < Math.max(1, Math.round(RATE / 10)); i += 1) {
    pending.push(one());
  }
  await Promise.all(pending);
  await sleep(Math.max(0, intervalMs * 10 - (Date.now() - tick)));
}

const percentile = (p) => {
  if (latencies.length === 0) return 0;
  const sorted = [...latencies].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};

const elapsed = (Date.now() - startedAt) / 1000;
console.log(
  JSON.stringify(
    {
      rate: RATE,
      durationSeconds: elapsed.toFixed(1),
      ok,
      failed,
      achievedPerSecond: (ok / elapsed).toFixed(1),
      p50Ms: percentile(50).toFixed(1),
      p95Ms: percentile(95).toFixed(1),
      p99Ms: percentile(99).toFixed(1),
    },
    null,
    2,
  ),
);
process.exit(failed === 0 ? 0 : 1);
