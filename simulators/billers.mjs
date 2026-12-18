#!/usr/bin/env node
/**
 * Local mock biller network for development and the assignment demo.
 *
 * ElectroCo : REST/JSON          http://127.0.0.1:4101
 * AquaCo    : SOAP-style XML     http://127.0.0.1:4102
 * TopUpNet  : async REST        http://127.0.0.1:4103
 * NetCo     : CSV drop folders  var/netco/out -> var/netco/in
 *
 * Failure injection travels in the biller fields: forceDelayMs, forceOutcome
 * (REFUSE | ERROR | FAIL | DUPLICATE_CALLBACK), or the seeded invalid values.
 */
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const HOST = process.env.SIMULATOR_HOST ?? '127.0.0.1';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const xml = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/xml' });
  res.end(body);
};
const field = (fields, name) =>
  Array.isArray(fields) ? fields.find((item) => item.fieldName === name)?.value : undefined;
const xmlTag = (body, tag) => new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i').exec(body)?.[1]?.trim();
const xmlField = (body, name) =>
  new RegExp(`<Field name="${name}">([^<]*)</Field>`, 'i').exec(body)?.[1]?.trim();

// ---------------------------------------------------------------- ElectroCo
const electroPayments = new Map();
let electroSeq = 0;
const electro = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  if (req.method === 'POST' && url.pathname === '/api/inquiries') {
    const body = JSON.parse((await readBody(req)) || '{}');
    await sleep(Number(field(body.fields, 'forceDelayMs') ?? 0));
    const meter =
      field(body.fields, 'meter') ??
      field(body.fields, 'meterNumber') ??
      field(body.fields, 'meterNo') ??
      'M-OK-350';
    if (meter === 'M-INVALID') return json(res, 422, { reason: 'INVALID_METER' });
    if (field(body.fields, 'forceOutcome') === 'INQUIRY_ERROR') {
      return json(res, 502, { reason: 'BILLER_DOWN' });
    }
    return json(res, 200, { amountEgp: '350.00', currency: 'EGP' });
  }
  if (req.method === 'POST' && url.pathname === '/api/payments') {
    const body = JSON.parse((await readBody(req)) || '{}');
    await sleep(Number(field(body.fields, 'forceDelayMs') ?? 0));
    if (field(body.fields, 'forceOutcome') === 'REFUSE') {
      return json(res, 422, { reason: 'METER_BLOCKED' });
    }
    if (field(body.fields, 'forceOutcome') === 'ERROR') {
      return json(res, 502, { reason: 'BILLER_DOWN' });
    }
    const externalReference = `ELC-${++electroSeq}`;
    electroPayments.set(externalReference, { status: 'SUCCESS', paymentRef: body.paymentRef });
    return json(res, 200, { status: 'SUCCESS', externalReference });
  }
  const match = /^\/api\/payments\/(.+)$/.exec(url.pathname);
  if (req.method === 'GET' && match) {
    const externalReference = decodeURIComponent(match[1]);
    const row = electroPayments.get(externalReference);
    if (!row) return json(res, 404, { status: 'FAILED', reason: 'NOT_FOUND' });
    return json(res, 200, { status: row.status, externalReference });
  }
  json(res, 404, { reason: 'NOT_FOUND' });
});

// ------------------------------------------------------------------- AquaCo
let aquaSeq = 0;
const aqua = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  if (req.method !== 'POST' || url.pathname !== '/soap') {
    return xml(res, 404, '<Fault><FaultCode>NOT_FOUND</FaultCode></Fault>');
  }
  const body = await readBody(req);
  await sleep(Number(xmlField(body, 'forceDelayMs') ?? 0));
  const account = xmlField(body, 'account') ?? xmlField(body, 'accountNumber') ?? 'A-OK';
  if (body.includes('<PaymentRequest>')) {
    if (account === 'A-OVER') {
      return xml(
        res,
        422,
        '<PaymentResponse><FaultCode>OVERPAY</FaultCode><FaultReason>Amount exceeds bill</FaultReason></PaymentResponse>',
      );
    }
    if (xmlField(body, 'forceOutcome') === 'REFUSE') {
      return xml(
        res,
        422,
        '<PaymentResponse><FaultCode>ACCOUNT_BLOCKED</FaultCode></PaymentResponse>',
      );
    }
    return xml(
      res,
      200,
      `<PaymentResponse><Status>SUCCESS</Status><ExternalReference>AQUA-${++aquaSeq}</ExternalReference></PaymentResponse>`,
    );
  }
  if (body.includes('<InquiryRequest>')) {
    if (account === 'A-OVER') {
      return xml(
        res,
        422,
        '<InquiryResponse><FaultCode>ACCOUNT_BLOCKED</FaultCode><FaultReason>Account blocked</FaultReason></InquiryResponse>',
      );
    }
    return xml(res, 200, '<InquiryResponse><AmountEgp>120.00</AmountEgp></InquiryResponse>');
  }
  return xml(res, 200, '<StatusResponse><Status>SUCCESS</Status></StatusResponse>');
});

// ----------------------------------------------------------------- TopUpNet
const topups = new Map();
let topupSeq = 0;
const postCallback = async (input) => {
  const body = JSON.stringify({
    eventId: randomUUID(),
    paymentRef: input.paymentRef,
    occurredAt: new Date().toISOString(),
    status: input.status,
    billerReference: input.externalReference,
    amountEgp: '50.00',
  });
  const secret = process.env.TOPUPNET_WEBHOOK_SECRET ?? 'topupnet-dev-secret';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomUUID();
  const signature =
    'sha256=' +
    createHmac('sha256', secret).update(`${timestamp}.${nonce}.${body}`).digest('hex');
  const send = () =>
    fetch(input.callbackUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-topupnet-signature': signature,
        'x-topupnet-nonce': nonce,
        'x-topupnet-timestamp': timestamp,
      },
      body,
    }).catch(() => undefined);
  setTimeout(() => {
    void send();
    if (input.duplicate) setTimeout(() => void send(), 250);
  }, 1000);
};
const topup = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  if (req.method === 'POST' && url.pathname === '/api/inquiries') {
    const body = JSON.parse((await readBody(req)) || '{}');
    await sleep(Number(field(body.fields, 'forceDelayMs') ?? 0));
    const msisdn = field(body.fields, 'msisdn') ?? field(body.fields, 'phoneNumber');
    if (msisdn === '0100INVALID') {
      return json(res, 422, { reason: 'INVALID_MSISDN' });
    }
    return json(res, 200, { amountEgp: '50.00', currency: 'EGP' });
  }
  if (req.method === 'POST' && url.pathname === '/api/topups') {
    const body = JSON.parse((await readBody(req)) || '{}');
    const forced = field(body.fields, 'forceOutcome');
    if (forced === 'REFUSE') return json(res, 422, { reason: 'MSISDN_BLOCKED' });
    const externalReference = `TUN-${++topupSeq}`;
    topups.set(externalReference, { status: forced === 'FAIL' ? 'FAILED' : 'SUCCESS' });
    if (body.callbackUrl) {
      void postCallback({
        callbackUrl: body.callbackUrl,
        paymentRef: body.paymentRef,
        externalReference,
        status: forced === 'FAIL' ? 'FAILED' : 'SUCCESS',
        duplicate: forced === 'DUPLICATE_CALLBACK',
      });
    }
    return json(res, 202, { status: 'ACCEPTED', externalReference });
  }
  const match = /^\/api\/topups\/(.+)$/.exec(url.pathname);
  if (req.method === 'GET' && match) {
    const row = topups.get(decodeURIComponent(match[1]));
    if (!row) return json(res, 404, { status: 'FAILED' });
    return json(res, 200, { status: row.status });
  }
  json(res, 404, { reason: 'NOT_FOUND' });
});

// -------------------------------------------------------------------- NetCo
const netcoOut = process.env.NETCO_DROP_DIR ?? 'var/netco/out';
const netcoIn = process.env.NETCO_RESULT_DIR ?? 'var/netco/in';
setInterval(() => {
  if (!existsSync(netcoOut)) return;
  for (const name of readdirSync(netcoOut).filter((entry) => entry.endsWith('.csv'))) {
    const rows = readFileSync(join(netcoOut, name), 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(1)
      .map((line) => line.split(',')[0]);
    mkdirSync(netcoIn, { recursive: true });
    writeFileSync(
      join(netcoIn, name.replace('.csv', '-result.csv')),
      ['payment_ref,status,result_code', ...rows.map((ref) => `${ref},SUCCESS,R-1`)].join('\n') +
        '\n',
    );
    renameSync(join(netcoOut, name), join(netcoOut, `${name}.processed`));
  }
}, 2000).unref();

// ------------------------------------------------------------------- start
const servers = [
  [electro, Number(process.env.ELECTROCO_PORT ?? 4101), 'ElectroCo'],
  [aqua, Number(process.env.AQUACO_PORT ?? 4102), 'AquaCo'],
  [topup, Number(process.env.TOPUPNET_PORT ?? 4103), 'TopUpNet'],
];
for (const [server, port, name] of servers) {
  server.listen(port, HOST, () => console.log(`${name} mock listening on http://${HOST}:${port}`));
}
console.log(`NetCo mock watching ${netcoOut} -> ${netcoIn}`);

const shutdown = () => {
  for (const [server] of servers) server.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
