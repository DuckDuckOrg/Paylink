# PayLink — Full-Grade Plan

**Date:** 2026-12-18  
**Branch audited:** `rebuild-pr82` (ahead of / behind `origin/main`)  
**Constraint:** Planning only; this file is the sole deliverable of the audit.  
**Local runtime preference:** use `devenv shell` + `devenv up` (Postgres, Redis, Kafka). Keep Docker Compose for assignment grading / CI verify, not day-to-day coding.

---

## 1. Assignment requirements (from PDF)

Source: `PayLink Year Work Project - Student Brief.pdf` (16 pages), extracted with `pdftotext`. Cross-checked against `docs/requirements.md` where the repo extends the brief.

### 1.1 Functional requirements (brief FR-1…FR-28)

| ID | Requirement | Priority |
| ---- | ----------- | -------- |
| FR-1 | Customer registers with basic verification | Must |
| FR-2 | Upgrade to verified raises limits | Should |
| FR-3 | View wallet balance (available + held) and history | Must |
| FR-4 | Top up via simulated card or agent cash | Must |
| FR-5 | Every balance change creates a ledger entry; balances from ledger | Must |
| FR-6 | Admin add / edit / disable billers and services | Must |
| FR-7 | List billers and required input fields | Must |
| FR-8 | Bill inquiry shows amount, fee, total before pay | Must |
| FR-9 | Pay a bill from the wallet | Must |
| FR-10 | Same idempotency key returns original result | Must |
| FR-11 | Payment follows §2.5 life cycle only | Must |
| FR-12 | Hold funds before biller call; release on failure | Must |
| FR-13 | Timeout → Unknown; re-query by retry rules | Must |
| FR-14 | Accept TopUpNet async callbacks; ignore duplicates | Must |
| FR-15 | ≥3 billers with different formats (ElectroCo, AquaCo, TopUpNet); NetCo optional in brief | Must |
| FR-16 | Fees per §2.6 including promotion | Must |
| FR-17 | Agent pays on behalf of customer; earns commission | Should |
| FR-18 | Over single-payment or daily limit → reject with reason | Must |
| FR-19 | >5 payments in 60s → block 10 minutes | Should |
| FR-20 | Support searches payment by reference + full history | Must |
| FR-21 | Support block / unblock account | Should |
| FR-22 | SMS + push on completion and failure | Must |
| FR-23 | Failed notifications retried 3× then undelivered | Should |
| FR-24 | Admin edits fee / limit values without redeploy | Should |
| FR-25 | Every money movement and admin action audited | Must |
| FR-26 | Daily reconciliation from settlement file | Should |
| FR-27 | Customer requests refund of completed payment; support approves | Could |
| FR-28 | Admin daily totals (payments, fees, commissions, failures/biller) | Could |

**Repo extensions (not in brief numbering):** `docs/requirements.md` adds FR-29 (2FA/RBAC), FR-30 (webhook crypto), FR-31 (saga/hold semantics), makes NetCo **required**, and expands life-cycle states (`PendingBatch`, `RefundRequested`, etc.). Treat the repo docs as the implementation contract when coding; treat the brief as the grading checklist.

**Business rules (§2.6):** daily limits 5k/30k EGP; min/max 5–10,000; fee tables; 0-fee promotion window; 40% agent commission; velocity >5/60s → 10 min block; live biller timeout 10s; Unknown re-query at 1/5/15 min (max 3); notification retry 3×; exact decimals.

**Hard cases (§2.7) — each needs ≥1 automated test:**

1. Duplicate payment request → one charge; second returns first result  
2. ElectroCo 12s → Unknown; money held; customer told processing  
3. AquaCo refuse → Failed; hold released; SMS with reason  
4. Concurrent payments, balance covers one → one success, one Rejected; never negative  
5. SMS down on completion → payment still completes; SMS retried then undelivered  
6. TopUpNet success callback twice → complete once; second ignored  
7. Settlement lists payment PayLink has as Failed → discrepancy flagged  
8. New biller → only new integration + config  

**Minimum modules (§3.1):** Accounts/Wallet, Biller Catalog, Payment Processing, Biller Integration, Fees/Commissions, Notifications, plus Fraud Checks and Reconciliation (marked “extra” but still expected by FRs / hard cases / architecture evolution).

### 1.2 Non-functional requirements (choose ≥6; expected set)

| Quality | Target |
| ------- | ------ |
| Correctness | Zero double charges / negative balances in concurrency + duplicate tests |
| Performance | 100 payments/s for 1 minute against mock billers |
| Resilience | One biller outage does not stop other billers |
| Modifiability | New biller touches only Biller Integration + config |
| Auditability | 100% of money movements audited (who/when/why) |
| Testability | ≥70% line coverage on domain logic in CI |

### 1.3 Grading rubric (100 points)

| Phase | Criterion | Points |
| ----- | --------- | ------ |
| 1 | Requirements: complete, testable, prioritised, ambiguities resolved | 10 |
| 1 | Diagrams: correct, consistent; AI errors documented and fixed | 10 |
| 1 | Docker + first CI workflow from clean clone | 5 |
| 1 | Prompt log: structured prompts, honest verdicts | 5 |
| 2 | Working system + documented API; all 8 hard cases pass | 10 |
| 2 | TDD evidence + coverage >70% | 10 |
| 2 | Design patterns: right pattern, critique of AI refactoring | 10 |
| 2 | ADRs, quality analysis, event-driven evolution | 10 |
| 2 | ElectroCo v2 absorbed by changing only the integration | 5 |
| 2 | Pipeline, local deploy + health + rollback, deployment comparison | 10 |
| 2 | Final report, README, 8-minute demo | 5 |
| 2 | Individual discussion: live change + questions | 10 |

**Deadlines (brief):** Phase 1 Wed 25 Nov (30 pts); Phase 2 Fri **18 Dec** (60 pts system); individual discussion from Sat 19 Dec (10 pts). Submit by tagging (`phase-1`, `final`) + uploading PDF. Late: −10% of that phase per day, max 3 days.

**Note:** Today’s date is **2026-12-18** (Phase 2 due date). Repo has tag `phase-1`; no `final` tag observed.

### 1.4 Integration restrictions

- Each biller is a **mock server** following the instructor contract; you may write the mocks and force failures.  
- Protocols: ElectroCo REST/JSON; AquaCo SOAP-style XML/HTTP; TopUpNet REST/JSON async + **your** callback URL; NetCo daily CSV (optional in brief; required in repo docs).  
- ElectroCo v2 change must touch **only** the ElectroCo integration.  
- Cards: only “simulated card” for top-up — no real card network / PCI required.  
- UI: “simple web page or CLI is enough; marks are for the backend.”

### 1.5 Deliverables & reports

**Phase 1:** requirements pack (`docs/requirements.md` + PDF), design pack under `/docs/design/` (use-case, domain, pay-bill + refund sequences, state, ER — PlantUML/Mermaid), Docker + CI skeleton, prompt log ≥5 entries (≥2 where AI was wrong). Tag `phase-1`.

**Phase 2:** working system + ≥3 mock billers + OpenAPI; TDD evidence (≥3 features failing-test-first); coverage >70%; 5 patterns with problem / before / AI / critique / final + folder map; ≥3 ADRs; quality analysis page; Notifications + Reconciliation via broker; ElectroCo v2 with file list proving isolation; CI builds/lints/tests/coverage/images; on `main` local deploy + health + rollback; **one-page cloud comparison** (not mandatory cloud deploy); final report ≤15 pages; 8-min demo; prompt log ≥5 new entries with ≥5 rejected AI suggestions; README stranger-runs with **two commands**.

### 1.6 ElectroCo change request

Field names change; amounts move from pounds to **piasters**; every request must be **signed**. Absorb by changing only ElectroCo integration. Report lists exact files changed.

### 1.7 Cloud / deployment (brief wording)

Not “must deploy to cloud.” Required: **local** stack deploy on `main` with health check + rollback, plus a **one-page comparison** of local vs two cloud options (e.g. VM + managed containers) on cost / scaling / risk.

---

## 2. Architecture map (codebase)

### 2.1 Deployables

Seven NestJS apps under `backend/apps/`, shared `@paylink/platform`, one Postgres (schema-per-service), Redis, Kafka.

| Service | Feature modules | Role |
| ------- | --------------- | ---- |
| S1 `s1-access-security` | auth, auth-rbac, gateway, webhook-ingress, ownership, outbox | Public gateway, auth/OTP/RBAC, TopUpNet webhook intake |
| S2 `s2-account-ledger` | account-ledger, audit-trail | Wallet, ledger, block, audit, internal holds/refunds |
| S3 `s3-payment-orchestration` | payments, fees-commissions, unknown-resolution, step-up, outbox | Pay path, fees, refunds, Unknown resolution (**mostly stubs**) |
| S4 `s4-fraud-risk` | fraud-checks | Limit rules admin; velocity internal API |
| S5 `s5-biller-integration` | biller-catalog, biller-integration, outbox | Catalog CRUD (**implemented**); outbound adapters (**stubs**) |
| S6 `s6-notification` | notifications, messaging, outbox | List/detail + OTP consumer; sender **unconfigured** |
| S7 `s7-reconciliation` | reconciliation, admin-analytics, messaging | Reports, discrepancies, daily totals; biller settlement parsers mostly stubs |

**Layers (consistent):** Controller → Service → Port → Prisma repository / HTTP|Kafka|Redis|fake adapter. Money is local ACID; cross-service = ports + saga/compensation (docs), never shared business tables.

### 2.2 Data / async flow (high level)

```
Client → S1 Gateway (auth) → owning service
Pay path (intended): S3 → S4 fraud → S2 hold → S5 biller → S3 state/outbox
  → Kafka → S6 notify / S7 project
TopUpNet: biller callback → S1 webhook → S5 intake → S3 settle
```

### 2.3 External integrations today

| Integration | Status |
| ----------- | ------ |
| TopUpNet webhook (S1) | Implemented (signature/nonce/dedup) |
| Biller HTTP adapters (Electro/Aqua/TopUp/NetCo) | **Stub** `NotImplementedException` scaffolds |
| Card gateway | `FakeCardGatewayAdapter` in-process (token prefixes for decline/unknown/pending) |
| SMS/push | `UnconfiguredNotificationGateway` (fails closed) |
| Kafka outbox / consumers | Present in S1/S3/S5/S6/S7 |
| Redis | Rate limit (S1), velocity counter (S4) |
| Standalone mock biller processes | **Absent** from Compose / devenv |

### 2.4 Frontend

**Absent.** No React/Vite/Next app in the repo.

### 2.5 DevOps / docs inventory

| Artifact | Status |
| -------- | ------ |
| `devenv.nix` / `devenv up` | Postgres + Redis + Kafka — **preferred local path** |
| `docker/docker-compose.yml` | Full 7 services + migrate jobs; **no mock billers** |
| `.github/workflows/ci.yml` | lint, build, test, security, verify; no coverage threshold |
| `docs/requirements.md`, `docs/design/*.puml`, `docs/report.md` | Phase-1 material present; report still claims all routes are 501 (stale) |
| `docs/adr/` | **Missing** |
| Pattern catalogue for grading | `design-patterns.md` exists but **not** in brief’s before/AI/critique format |
| `prompts/prompt-log.md` | 60 table rows (ample for Phase 1/2 counts) |
| Tag `phase-1` | Present |
| Tag `final` | **Absent** |

---

## 3. Gap analysis

Severity: **P0** blocks demo / hard cases / build; **P1** loses substantial rubric points; **P2** polish / Should-Could / discussion risk.

### 3.1 Broken (verified by command)

| Finding | Evidence | Severity | Rubric |
| ------- | -------- | -------- | ------ |
| S2 TypeScript build fails | `npm --prefix apps/s2-account-ledger run build` → `TS2339: Property 'staffRoleChange' does not exist on type 'PrismaService'` in `prisma-staff-role.repository.ts:34`. Schema model exists (`schema.prisma:185+`); generated client stale → need `prisma generate` (+ migrate if DB behind). | P0 | Working system (10); Pipeline (10) |
| S1 module-graph boot test fails | `backend/test/unit/s1-module-graph.spec.ts` — `spawnSync` status `null` (likely 20s timeout after rebuild). Observed under `npm test -- --maxWorkers=2` with Postgres/Redis **down**. | P0 | Working system / CI |
| Integration suites skipped without infra | Same run: **13 skipped**, 87 passed, 1 failed (891 tests). Re-run with `devenv up` required before claiming green. | P0 | Working system; Testability |
| Gate script EXIT misleading if piped | Shell `npm test \| tail` reported exit 0 despite failure — always check Jest summary, not piped `$?`. | — | Process |

**Format + lint:** `format:check` and `lint` **passed** in `devenv shell` (2026-12-18).

### 3.2 Stubbed / TODO / fake (HTTP contract still 501)

| Finding | Path | Severity | Rubric / FR |
| ------- | ---- | -------- | ----------- |
| All S3 payment + fee admin routes stub | `payments.service.ts:16-60`, `fees-commissions.service.ts`; SPEC `stub` rows S3-PAY/REF/FEE/UNKNOWN | P0 | FR-8…16,20,24,27; hard cases 1–5; Working system |
| S5 outbound biller adapters stub | `electro-co-adapter.adapter.ts` (and Aqua/TopUp/NetCo/factory/resilience/batch) | P0 | FR-15; Modifiability; ElectroCo v2 prep |
| S7 settlement parsers for real billers stub | `*-settlement-parser.adapter.ts` | P1 | FR-26; hard case 7 (partial via classifier only) |
| S2 internal refund credit 501 | `internal-refunds.controller.ts:15-17`, `refund-service.service.ts` | P1 | FR-27 / S3-4 dependency |
| Fraud pipeline filter scaffolds unused on pay | `amount-tier-limit-filter.service.ts`, `blocked-account-filter.service.ts`, `fraud-check-pipeline.service.ts` | P1 | FR-18/19; hard case 4 |
| Fee Strategy classes stub | `flat/percent/tiered/zero-fee-strategy.service.ts`, `fee-calculator.service.ts`, … | P0 | FR-16; Pattern “Strategy” |
| Payment state machine / idempotency / saga services stub | `payment-state-machine.service.ts`, `idempotency-store.service.ts`, `saga-coordinator` (per design-patterns.md pointers) | P0 | FR-10–13; Patterns State/Saga |
| S6 SMS/push helpers stub + Unconfigured gateway | `sms-push-sender.service.ts`, etc.; module binds Unconfigured | P1 | FR-22/23; hard case 5 |
| Card “simulator” is in-process fake only | `card-gateway.fake.ts` | P2 | FR-4 (acceptable if documented; brief allows simulated card) |
| Dead NIE methods on S2 wallet service | `accounts-wallet.service.ts` audit stubs unused by controller | P2 | Quality |

**SPEC truth:** 14/44 operations still `stub` (all S3). OpenAPI has **44** `operationId`s.

### 3.3 Missing (required by brief, absent or incomplete)

| Finding | Severity | Rubric |
| ------- | -------- | ------ |
| Standalone mock biller servers + Compose/devenv wiring | P0 | Working system; Docker; Performance NFR |
| `docs/adr/` (≥3 ADRs) | P1 | Architecture ADRs (10) |
| Deployment comparison page (local vs 2 cloud options) | P1 | Pipeline/deploy (10) |
| Coverage gate >70% in CI | P1 | TDD/coverage (10) |
| Pattern write-ups in brief format (before / AI / critique) for exactly 5 graded patterns | P1 | Design patterns (10) |
| React/frontend app | P2* | Brief: marks for backend; **team asked for React phase** |
| `final` git tag + final report PDF ≤15 pages + 8-min demo | P0 (deadline day) | Final report/demo (5) |
| ElectroCo v2 (signed, piasters, new fields) | P1 | ElectroCo v2 (5) — after v1 adapters exist |
| Documented local deploy-on-main + rollback runbook usable by stranger in 2 commands | P1 | Pipeline (10); README |
| Performance proof 100 pay/s × 1 min | P1 | NFR Performance |
| ISSUES.md ticks lag SPEC for S2-2..4, S5-1..2, F5 | P2 | Process / AGENTS.md |

\*Frontend is **not** a brief scoring lever; include only after hard cases and S3 path are green unless demo UX is required for the video.

### 3.4 Missing or weak tests

| Gap | Evidence | Severity | Rubric |
| --- | -------- | -------- | ------ |
| Hard cases 1–5 lack pay-path E2E | S3 stub; no dedicated Electro 12s / Aqua refuse / concurrent pay suites | P0 | 8 hard cases (10) |
| Hard case 6 | Covered: webhook/callback dedup specs | OK | — |
| Hard case 7 | Partial: `s7-discrepancy-classifier.spec.ts` | P1 | Need settlement import round-trip |
| Hard case 8 | Architectural only; adapters stub | P1 | Modifiability |
| F3 harness “44 routes × ≥2 tests” | ISSUES `[ ]` F3 | P1 | Testability |
| No coverage threshold | `package.json` has `test:cov`; CI runs `npm test` only | P1 | Coverage (10) |
| Integration need `devenv up` | 13 suites skipped without Postgres | P0 | Correctness |

### 3.5 Quality gaps (rubric penalties)

| Gap | Detail | Rubric |
| --- | ------ | ------ |
| Stale Phase-1 report claim | `docs/report.md` abstract: “every business route remains a 501 stub” — false vs implemented S1/S2/S4/S5/S6/S7 | Final / honesty |
| Microservices vs brief Phase-1 monolith | Brief asks modular monolith first then evolve; repo already 7 services — defend in ADR | Architecture (10) |
| NetCo Must in repo vs optional in brief | `docs/requirements.md` §2.4 vs PDF FR-15 | Ambiguity (see §9) |
| F9 doc contradictions | ISSUES open: gateway / API host / Portainer | Diagrams / docs consistency |
| H2 full-stack verify on main | Partially in CI `verify` job; ISSUES still open | Pipeline (10) |

### 3.6 What already secures points (do not redo)

- Phase-1 tag, requirements, PlantUML design pack, prompt log volume  
- CI + Docker foundation; `devenv` for local infra  
- Implemented: S1 auth/webhook, S2 wallet/block/audit/register, S4 limit admin + velocity API, S5 catalog, S6 notification query + OTP consumer, S7 recon/analytics reads, outbox relay tests, route contract (H1), SPEC traceability (F8)  
- Pattern *ideas* already sketched in `design-patterns.md` (need grading-shaped write-ups + working S3 code)

---

## 4. Phased plan

**Verification environment (all phases):**

```bash
devenv up          # Postgres, Redis, Kafka
devenv shell       # Node, Prisma engines, tools
# then: migrate, kafka topics, npm gate
```

Do **not** rely on Docker for daily red/green. Use Compose only when validating the assignment’s Docker/CI story.

---

### Phase 0 — Baseline fixes

**Goal:** `format:check`, `lint`, `build`, and `npm test -- --maxWorkers=2` green with `devenv up`.

**Tasks:**

1. In S2: `npx prisma generate` (and `migrate deploy` against devenv Postgres if needed) so `staffRoleChange` exists on `PrismaService`.  
2. Fix or stabilize `s1-module-graph.spec.ts` (timeout / build dependency / env) so status is `0`.  
3. Re-run full gate inside `devenv shell` with infra up; un-skip integration suites.  
4. Align `ISSUES.md` ticks with SPEC only after user confirmation (AGENTS.md).  
5. Record baseline coverage number via `npm run test:cov` (no threshold yet).

**Files touched (expected):**  
`backend/apps/s2-account-ledger/node_modules/.prisma/**` (generated), possibly `prisma-staff-role.repository.ts`, `s1-module-graph.spec.ts`, CI/docs only if pin scripts need updates.

**Acceptance:**

- [ ] `devenv up` healthy (`pg_isready`, Redis PONG, Kafka topics).  
- [ ] `npm run format:check && npm run lint && npm run build && npm test -- --maxWorkers=2` all exit 0.  
- [ ] No TS2339 on S2.

**Rubric secured:** unblocks Working system (10) and Pipeline (10) measurement.

---

### Phase 1 — Core completion

**Goal:** Implement all remaining Must-path behaviour so the 14 S3 stubs and biller adapters are real; wire fraud, fees, hold/settle, Unknown, notifications on payment events.

**Ordered slices (match ISSUES / SPEC):**

| Slice | Scope | Key files |
| ----- | ----- | --------- |
| 1.1 Fees engine | Strategy + versioning + promotions admin | `s3/.../fees-commissions/**`, SPEC S3-FEE-* |
| 1.2 Inquiry + quote | S3 inquire → S5 adapter inquire | `payments.service.ts`, S5 adapters |
| 1.3 Pay saga | Idempotency → fraud/limits → S2 hold → S5 pay → state machine → outbox | `payments/**`, S2 internal hold ports, S4 velocity/limits |
| 1.4 Unknown + requery | Worker + resolve endpoint | `unknown-resolution/**` |
| 1.5 Payment read APIs | search/get/history | `payment-search-service`, controllers |
| 1.6 Refunds | request/approve/reject + S2 credit | S3 REF + `s2/.../refund-service` |
| 1.7 Notifications on pay events | Replace Unconfigured with mock SMS/push adapter; retry 3× | S6 workers/senders |
| 1.8 Settlement parsers | Electro/Aqua/TopUp/NetCo file formats | S7 adapters |
| 1.9 F5 close-out | Prove S3→S4→S2 resilient HTTP against fakes; tick F5 when AC met | platform + adapters |

**Follow AGENTS.md loop:** fill SPEC TBD → failing tests named `<SPEC id> - …` → ports/repos → service → mark SPEC `implemented`.

**Acceptance:**

- [ ] Zero `NotImplementedException` on the 14 S3 public operations and on S5 adapter `inquire`/`pay`/`queryStatus` used by pay path.  
- [ ] Money paths use `withTransactionRetry`, local transactions, named compensations.  
- [ ] Duplicate idempotency and hold-release behaviours match `docs/requirements.md` §2.5–2.6.  
- [ ] Service tests green under devenv.

**Rubric secured:** Working system (10); FR Must set; Correctness/Auditability NFRs; Patterns (State, Strategy, Saga, Adapter) become demonstrable.

---

### Phase 2 — Tests

**Goal:** Close hard-case and coverage gaps; make CI enforce ≥70% domain coverage.

**Tasks:**

1. Dedicated automated tests for hard cases 1–8 (pay path against mock billers).  
2. Integration tests for S3 pay, S5 adapter HTTP, S2 concurrent ledger, S6 notification retry.  
3. Finish F3 harness if still short of “≥2 tests per route”.  
4. Add Jest `coverageThreshold` for domain packages + CI `test:cov` step.  
5. Preserve TDD commit history for ≥3 features (fees, pay, Unknown or refund).

**Files:** `backend/test/unit/**`, `backend/test/integration/**`, `.github/workflows/ci.yml`, `backend/package.json`.

**Acceptance:**

- [ ] Each hard case has a named failing-then-passing test.  
- [ ] Coverage report ≥70% on agreed domain globs in CI.  
- [ ] Full gate green with `devenv up`.

**Rubric secured:** Hard cases (10); TDD/coverage (10); Correctness NFR.

---

### Phase 3 — Simulators (mock card network + mock billers)

**Goal:** External mock services Speak only the brief’s protocols; app talks to them solely through S5 (billers) and S2 card port (card). Failure modes injectable.

#### 3.1 ElectroCo mock (REST/JSON)

| Item | Spec |
| ---- | ---- |
| Base | `http://127.0.0.1:4101` (config via env) |
| Inquiry | `GET/POST` meter → `{ amount, currency, dueDate }` or error object |
| Pay | immediate success/refuse JSON; unique reference |
| Status | `queryStatus(reference)` |
| Failures | `X-Mock-Delay: 12000` → timeout; decline codes; invalid meter |
| Seed | meters `M-OK-350`, `M-INVALID` |

#### 3.2 AquaCo mock (SOAP-style XML over HTTP)

| Item | Spec |
| ---- | ---- |
| Base | `http://127.0.0.1:4102` |
| Inquiry | XML account validate |
| Pay | exact amount only; refuse overpay |
| Failures | 2–4s delay default; refuse with XML fault codes |
| Seed | accounts `A-OK`, `A-OVER` |

#### 3.3 TopUpNet mock (async REST)

| Item | Spec |
| ---- | ---- |
| Base | `http://127.0.0.1:4103` |
| Submit | returns `accepted` + event id |
| Callback | later POST to PayLink S1 webhook URL with signed body |
| Failures | duplicate callback; delayed callback; failed status; bad signature |
| Seed | MSISDNs `0100…` success / fail maps |

#### 3.4 NetCo mock (optional per brief / required per repo)

| Item | Spec |
| ---- | ---- |
| Drop dirs | `./var/netco/out` upload, `./var/netco/in` results |
| Behaviour | accept CSV; emit result next “day” via clock hook |
| Failures | missing result by T+2 |

#### 3.5 Card simulator

Prefer promoting `FakeCardGatewayAdapter` to a tiny HTTP mock **or** keep in-process fake behind `CardGatewayPort` (document as allowed “simulated card”). Failure tokens already: `tok_decline`, `tok_unknown`, `tok_pending`.

#### 3.6 Wiring

- New package e.g. `simulators/` with one process or four small Node servers.  
- `devenv` processes **or** Compose services for grading.  
- Env URLs in S5 only.

**Acceptance:**

- [ ] Pay path hits mocks over network (not in-adapter hardcoding of bills).  
- [ ] Forced timeout / decline / invalid account / duplicate callback demonstrated by tests.  
- [ ] Compose still starts app + DB + mocks (brief Docker requirement).  
- [ ] Day-to-day: `devenv up` + simulator processes.

**Rubric secured:** Working system; Resilience/Modifiability NFRs; Performance harness target; ElectroCo v2 isolation surface.

---

### Phase 4 — Frontend (React)

**Goal:** Thin React client for demo flows; marks remain backend-weighted per brief.

**Pages (map to API):**

| Page | Endpoints |
| ---- | --------- |
| Login / OTP | S1 auth |
| Wallet balance + history + top-up | S2 wallet |
| Biller list + service fields | S5 catalog |
| Inquire + pay (show fee/total) | S3 inquire/pay |
| Payment detail / history | S3 get/history |
| Support search / block | S3 search, S2 block |
| Admin fees / limits / billers | S3 fees, S4 limits, S5 admin |
| Notifications list | S6 |

**Tasks:** Vite+React app under `frontend/`; API base = S1 gateway; problem+json error surfacing; auth token storage; no business logic duplication.

**Acceptance:**

- [ ] Demo path: register/login → top-up → inquire → pay → see notification/payment state.  
- [ ] Errors from 4xx/5xx problem+json shown clearly.  
- [ ] README documents frontend start (may be 3rd command — brief “two commands” applies to backend stack; call out explicitly).

**Rubric secured:** Demo video clarity (5); not a primary scoring module.

---

### Phase 5 — Phase-1 report

**Goal:** Produce / refresh the Phase-1 PDF **as the assignment specifies**, reflecting **baseline design before ElectroCo v2** (no v2 claims).

**Tasks:**

1. Sync `docs/report.md` with reality (remove “all 501” claim; keep Phase-1 scope narrative).  
2. Ensure requirements pack ≥25 user stories given/when/then; ≥6 NFRs measured.  
3. Diagram consistency pass (`docs/design/*` vs code ownership).  
4. Export PDF for course page; confirm tag `phase-1` contents (historical — already tagged; do not rewrite history; add errata if needed).  
5. Prompt-log entries already sufficient; verify ≥2 “AI wrong → improved prompt” rows.

**Acceptance:**

- [ ] Report matches brief Phase-1 contents list.  
- [ ] No ElectroCo v2 in this artifact.  
- [ ] Ambiguities section lists open questions (see §9).

**Rubric secured:** Phase-1 Requirements (10), Diagrams (10), Prompt log (5) — mostly retrospective; fix honesty gaps.

---

### Phase 6 — ElectroCo change request (separate later commit)

**Goal:** Git history shows v1 working, then a **later commit/PR** only under ElectroCo integration for v2.

**Tasks:**

1. Freeze v1 adapter + mock contract tests green.  
2. Introduce v2: new field names, amounts in piasters, request signing (algorithm TBD — see §9).  
3. Change **only** `s5-biller-integration` ElectroCo adapter (+ its mock + tests). No S3/S2/OpenAPI money-unit changes if adapter converts at the boundary.  
4. Impact analysis note: design (Adapter boundary), code (file list), tests (contract tests swapped to v2).  
5. Report appendix: exact files changed; prove other modules untouched (`git show --stat`).

**Acceptance:**

- [ ] Distinct commit(s) after v1.  
- [ ] Pay path still green; only ElectroCo files in the diff.  
- [ ] Mock supports v2 signing + piasters.

**Rubric secured:** ElectroCo v2 (5); Modifiability NFR.

---

### Phase 7 — Cloud deployment (comparison + local deploy)

**Goal:** Satisfy brief’s **local deploy + comparison**; optionally spike one cloud target for credibility.

**Tasks:**

1. Document stranger path: ideally two commands (Compose) **and** devenv alternative for developers.  
2. On `main`: workflow or runbook that deploys full stack locally, health-checks (`/api/v1/health/ready`), rollback steps.  
3. One-page comparison: local Compose vs (A) single VM (e.g. Hetzner/DigitalOcean) vs (B) managed containers (e.g. Cloud Run / ECS / ACI) — cost, scaling, risk.  
4. Assumption: actual cloud deploy is **stretch**, not required for the 10 points if comparison + local deploy are solid.  
5. Secrets: env files untracked; CI uses GitHub secrets; no secrets in repo.

**Acceptance:**

- [ ] Health check documented and automated.  
- [ ] Rollback documented and tested once.  
- [ ] Comparison page in `docs/deployment.md` or final report.  
- [ ] H2 / verify job behaviour understood on `main`.

**Rubric secured:** Pipeline / local deploy / comparison (10).

---

### Phase 8 — Final report

**Goal:** ≤15-page final PDF + README two-command run + 8-min demo + `final` tag.

**Contents (brief):** architecture overview; pattern catalogue (5 with critique); test/coverage results; pipeline; ElectroCo v2 file list; deployment comparison; AI lessons with prompt-log numbers; team roles.

**Demo script:** pay via mock biller; failed payment → hold release / refund path; pipeline deploy snippet.

**Acceptance:**

- [ ] Tag `final` contains all Phase-2 artifacts.  
- [ ] PDF uploaded; demo recorded.  
- [ ] Individual discussion prep: practice live “add fee rule / biller / channel” in 20 minutes.

**Rubric secured:** Final report/demo (5); supports discussion (10).

---

## 5. Risks

| Risk | Impact | Mitigation |
| ---- | ------ | ---------- |
| **Phase-2 due today (2026-12-18)** | Late penalty or zero after 3 days | Prioritize Phase 0 → S3 pay Must path → hard cases 1–6 → tag `final` minimal; defer React polish |
| S3 is entire payment product | 10+ FRs blocked | Vertical slice inquire→pay→notify before admin niceties |
| ElectroCo v2 crypto unspecified | Cannot implement signing correctly | Ask TA; isolate behind port; feature-flag v2 |
| 100 pay/s NFR | Fail Performance | Measure early against mocks; document if hardware-bound |
| Brief monolith vs 7 services | Architecture marks | ADR explaining evolution already done |
| Coverage grind | Time sink | Threshold only on domain folders, not DTOs |
| ISSUES vs SPEC drift | Agent confusion | SPEC + tests are source of truth; tick ISSUES only with user OK |
| Docker vs devenv split-brain | Broken TA clone | Keep Compose green for grading; document both |
| Notification Unconfigured | Hard case 5 fails | Mock gateway before demo |
| Concurrent pay untested | Correctness NFR | Explicit integration test with FOR UPDATE |

---

## 6. Suggested commit sequence

1. `fix(s2): regenerate Prisma client for StaffRoleChange` (+ any boot-test fix) — Phase 0  
2. `test(s3): failing specs for inquire/pay/fees` — TDD start  
3. `feat(s3): fee strategies and admin fee/promotion APIs`  
4. `feat(s5): ElectroCo/AquaCo/TopUpNet adapter v1 against simulators`  
5. `feat(simulators): add mock biller processes and devenv/compose wiring`  
6. `feat(s3): pay-bill saga with hold, fraud check, outbox`  
7. `feat(s3): Unknown requery worker and resolve endpoint`  
8. `feat(s3): payment search/detail/history`  
9. `feat(s3/s2): refund request/approve/reject + credit`  
10. `feat(s6): mock notification gateway with 3× retry`  
11. `test: hard cases 1–8 + coverage threshold in CI`  
12. `docs(adr): style, communication, data ownership + quality analysis`  
13. `docs(patterns): five graded pattern write-ups with AI critique`  
14. `docs(deploy): local health/rollback + cloud comparison`  
15. **Later:** `feat(s5): ElectroCo API v2 (piasters + signed requests)` — Phase 6 isolation  
16. `feat(frontend): React demo client` (optional ordering — after 11 if time-boxed)  
17. `docs(report): final report + README two-command path`  
18. Tag `final`

Each endpoint slice should remain **one PR** per AGENTS.md where practical.

---

## 7. Requirement → phase traceability

| Requirement / rubric item | Phase(s) |
| ------------------------- | -------- |
| Build/lint/test green | 0 |
| FR-1,2,3,4,5,21,25 (wallet/audit — largely done) | 0 verify; 1 only if gaps |
| FR-6,7 (catalog — done) | 0 verify; 3 for live listing vs mocks |
| FR-8,9,10,11,12,13,16 | 1, 2, 3 |
| FR-14 (webhook — done) | 0 verify; 2 hard case 6 |
| FR-15 billers + adapters | 1, 3 |
| FR-17 agent commission | 1 (with pay Completed) |
| FR-18,19 fraud/limits/velocity | 1 |
| FR-20 payment search/history | 1 |
| FR-22,23 notifications | 1, 2 (hard case 5) |
| FR-24 fee/limit admin | 1 (S3 fees + existing S4) |
| FR-26,28 recon/analytics | 1 parsers; 0 verify reads |
| FR-27 refunds | 1 |
| Hard cases 1–8 | 2 (+ 3 mocks) |
| NFR Correctness / Auditability | 1–2 |
| NFR Performance 100/s | 3 (+ bench harness) |
| NFR Resilience / Modifiability | 3, 6 |
| NFR Testability 70% | 2 |
| Phase-1 requirements/diagrams/prompt | 5 (refresh) |
| Docker + CI | 0, 7 (Compose kept) |
| 5 design patterns graded write-up | 1 (code) + docs in 5/8 |
| ≥3 ADRs + event evolution | 7/8 docs (evolution largely present) |
| ElectroCo v2 | 6 |
| Local deploy + cloud comparison | 7 |
| React UI | 4 |
| Final report / demo / `final` tag | 8 |
| Individual discussion | Prep during 8 |

---

## 8. Open questions (do not guess)

1. **ElectroCo v2:** exact field names, piaster encoding (integer? scale?), and signature algorithm / headers — not in the PDF. Instructor contract?  
2. **NetCo:** brief FR-15 marks NetCo optional; `docs/requirements.md` makes all four Must. Which is grading authority?  
3. **Architecture vs brief:** is the existing 7-service split acceptable without a documented “monolith-first then split” narrative, or must ADRs explicitly justify skipping the monolith milestone?  
4. **Simulated card:** is in-process `FakeCardGatewayAdapter` enough, or must it be a separate mock HTTP service like billers?  
5. **Cloud:** confirm that a written comparison without a live cloud deployment earns the full 10 points.  
6. **AGENTS.md vs brief UI:** team wants React (Phase 4); brief says backend marks only — is frontend required for the 8-min demo?  
7. **Deadline:** Phase 2 due 18 Dec 2026 (today). Is late submission planned, or is a minimal `final` tag today mandatory?  
8. **ISSUES.md:** SPEC marks S2-2..4 and S5-1..2 implemented while ISSUES still `[ ]` — confirm ticks after user acceptance per AGENTS.md.  
9. **F5 / F3 / F9 / H2:** treat as still open work or checklist lag?  
10. **Conflict:** user directs day-to-day `devenv up`; brief grades Docker Compose clean clone — keep both, but which is the tagged `final` “two commands” path?

---

## 9. Evidence log (commands / reads)

| Action | Result |
| ------ | ------ |
| `pdftotext` on Student Brief | 16 pages, requirements/rubric extracted |
| Read `AGENTS.md`, `ISSUES.md`, `docs/requirements.md`, `docs/report.md`, `design-patterns.md` | Spec philosophy + drift notes |
| Grep `NotImplementedException` | Concentrated in S3 + S5 adapters + scaffolds |
| SPEC tables | S3 all `stub`; S1/S2/S4/S5/S6/S7 implemented rows |
| `npm run format:check` / `lint` | Pass |
| `npm --prefix apps/s2-account-ledger run build` | Fail TS2339 `staffRoleChange` |
| `npm test -- --maxWorkers=2` (infra down) | 1 fail (`s1-module-graph`), 13 skipped, 87 passed |
| `devenv up` | Postgres accepting; Redis PONG |
| Glob `**/*.{tsx,jsx}` / `docs/adr` | Frontend absent; ADRs absent |
| `git tag -l` | `phase-1` yes; `final` no |

Items not re-run after `devenv up` (full gate with migrations + integration): marked **assumption** until Phase 0 execution — integration skips should clear once DB migrated.
