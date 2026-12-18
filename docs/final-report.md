# PayLink - Final Report (Phase 2)

Date: 2026-12-18 · Repository: `DuckDuckOrg/Paylink` · Branch: `rebuild-pr82`

## 1. What was built

PayLink is a bill-payment and wallet platform for Egyptian customers, agents and
support staff. The delivered system has seven independently deployable NestJS
services behind one S1 gateway, one PostgreSQL server with a schema per service,
Redis for cache/locks/rate limits and Kafka for asynchronous events.

| Subsystem | Responsibility |
| --- | --- |
| S1 Access & Security | Login, OTP, RBAC, webhook ingress, path-prefix gateway |
| S2 Account & Ledger | Wallet, double-entry ledger, holds, settlement, refund credit, blocks, audit |
| S3 Payment Orchestration | Inquiry, fees/promotions, pay saga, state machine, Unknown resolution, refunds, reads |
| S4 Fraud & Risk | Limit rules, daily allowance, velocity block, fraud pipeline |
| S5 Biller Integration | Catalog CRUD, four biller adapters, callback intake, NetCo batch |
| S6 Notification | Payment-result consumer, template, simulated SMS/push, 3x retry then undelivered |
| S7 Reconciliation | Settlement import, reconciliation engine, discrepancies, daily totals |

Money is ACID inside one service. Cross-service money steps are saga steps with a
named compensation; no document or test claims a distributed transaction. The
reasoning is recorded in [`adr/`](adr/).

## 2. Design patterns (graded five)

The full problem / before / AI suggestion / critique / final write-up is in
[`design/class/design-patterns.md`](design/class/design-patterns.md). Summary:

| Pattern | Where | What it buys |
| --- | --- | --- |
| State machine + compare-and-set | S3 `payment-state-machine`, `payment-transaction-manager` | No illegal or lost payment transition |
| Saga with compensation | S3 `saga-coordinator`, `pay-bill` | Cross-service money without 2PC; timeout keeps the hold |
| Strategy | S3 `fees-commissions/*-strategy` | New fee formula without editing the pay path |
| Transactional outbox + relay | Every producing service | State change and event never diverge |
| Ports & Adapters + Repository | Every feature | Prisma/HTTP/biller protocol stay at the edge |

The critique in each write-up records the AI suggestion that was rejected and why.

## 3. Tests and coverage

Run with `devenv up` and the integration URL set:

```bash
cd backend
INTEGRATION_DATABASE_URL=postgresql://paylink:paylink@localhost:5432/paylink npm run test:integration
npm run test:cov -- --maxWorkers=2
npm run coverage:domain
```

Latest results:

| Metric | Result |
| --- | --- |
| Unit + contract + boot suites | 102 suites passed, 15 integration suites skipped in the unit run |
| Integration suites (with Postgres) | 13 passed, 1 skipped |
| Total tests | 974 (865 passed in the unit run, 109 integration) |
| Overall line coverage | 69.76% (Jest global gate 68) |
| Domain-folder line coverage | 71.58% (gate 70, `backend/scripts/check-domain-coverage.mjs`) |

The eight brief hard cases each have a named automated test:

| # | Test |
| --- | --- |
| 1 Duplicate payment | `test/unit/s3-pay-bill.spec.ts` - Hard Case 1 |
| 2 ElectroCo 12 s timeout | `test/unit/s3-pay-bill.spec.ts` - Hard Case 2 |
| 3 AquaCo refusal releases hold | `test/unit/s3-pay-bill.spec.ts` - Hard Case 3 |
| 4 Concurrent payments never negative | `test/integration/s2-hold-ledger.spec.ts` - Hard Case 4 |
| 5 SMS down does not stop payment | `test/unit/s6-notification-dispatch.spec.ts` - Hard Case 5 |
| 6 Duplicate TopUpNet callback | `test/unit/webhook-ingress.spec.ts` - Hard Case 6 |
| 7 Settlement success vs local Failed | `test/unit/s7-reconciliation-engine.spec.ts` - Hard Case 7 |
| 8 New biller needs only adapter + key | `test/unit/s5-biller-adapters.spec.ts` - Hard Case 8 |

## 4. Pipeline and local deployment

`.github/workflows/ci.yml` runs format, lint, build, tests with the coverage gate,
security scanning and the verification job. Local deployment and rollback:

```bash
cd docker && ../scripts/docker/up.sh
curl -fsS http://localhost:3000/api/v1/health/ready
PAYLINK_TAG=<previous-tag> ../scripts/docker/up.sh   # rollback
```

The full local vs VM vs managed-containers comparison (cost, scaling, risk) is in
[`deployment.md`](deployment.md).

## 5. ElectroCo API v2 change request

The v2 change is absorbed inside the ElectroCo integration. It renames the
request fields (`service`, `billFields`), sends amounts as piasters, converts
back to EGP at the boundary, and signs every request with HMAC-SHA256 over
`timestamp.body` (`x-electro-timestamp`, `x-electro-signature`).

Files changed for v2:

```
backend/apps/s5-biller-integration/src/biller-integration/adapters/electro-co-adapter.adapter.ts
backend/test/unit/s5-biller-adapters.spec.ts
```

No S3, S2, S4, S6, S7 or OpenAPI money-unit change was needed: S3 still sees EGP
through `BillerAdapter`. The test asserts signed v2 inquiry, pay and status
against an HTTP mock that rejects a bad signature.

## 6. Mock biller network

`simulators/billers.mjs` (dependency-free Node) speaks the four protocols:

| Biller | Protocol | Address |
| --- | --- | --- |
| ElectroCo | REST/JSON | `127.0.0.1:4101` |
| AquaCo | SOAP-style XML | `127.0.0.1:4102` |
| TopUpNet | async REST + signed callback | `127.0.0.1:4103` |
| NetCo | CSV drop folders | `var/netco/out` -> `var/netco/in` |

Failure injection travels through biller fields (`forceDelayMs`,
`forceOutcome=REFUSE|ERROR|FAIL|DUPLICATE_CALLBACK`) so it passes through the real
adapters. It runs as a `devenv up` process or standalone.

## 7. AI-assisted workflow

The prompt log is in `prompts/prompt-log.md` (60 rows at Phase 1). AI was used
for extraction, drafting and review; every suggestion was checked against the
financial-integrity constraints. Rejected examples recorded in this phase
include: a boolean `isPaid` flag instead of the state machine, a two-phase-commit
claim across services, mocking Prisma directly instead of using ports, a global
Jest coverage threshold that would have failed at 70% on non-domain code, and a
per-file coverage glob that Jest applies per file rather than in aggregate.
Accepted-and-corrected examples: the outbox relay split, the idempotency-key
claim order, and the S6 retry cap.

## 8. Team roles

- Backend and ledger: _fill in_
- Biller integration and simulators: _fill in_
- DevOps, CI and docs: _fill in_

## 9. Eight-minute demo script

1. (1 min) Show the architecture and the seven services; open the pattern doc.
2. (2 min) Login + OTP in the React client, top up the wallet, show the ledger entry.
3. (2 min) Inquiry against ElectroCo mock, pay, show COMPLETED and the notification.
4. (1 min) Force AquaCo refusal: FAILED, hold released, SMS with the reason.
5. (1 min) Force ElectroCo 12 s timeout: UNKNOWN, hold kept, re-query resolves it.
6. (1 min) Duplicate callback / duplicate idempotency key: one effect only.
7. (1 min) Reconciliation: import a settlement, show a flagged discrepancy.
8. (30 s) CI pipeline and rollback.

## 10. Known limits and open questions

- The ElectroCo v2 signature algorithm was not in the brief; HMAC-SHA256 is the
  documented choice and is isolated in the adapter.
- The brief marks NetCo optional; `docs/requirements.md` makes it required, so
  all four billers are implemented.
- The simulated card gateway is in-process (`FakeCardGatewayAdapter`), which the
  brief allows; billers are real HTTP mocks.
- Docker Compose is the grading path; `devenv` is the day-to-day path.
- `ISSUES.md` ticks lag SPEC on some rows and are updated only after user
  acceptance, per `AGENTS.md`.
