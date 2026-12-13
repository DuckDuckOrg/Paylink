# F1 — TDD implementation plan (typed repositories and entities)

Issue: **F1** `chore(backend): generate typed repositories and entities from Prisma schema` ([issue #7](https://github.com/DuckDuckOrg/Paylink/issues/7)).
This document is the execution plan. It does **not** tick `ISSUES.md` and does not commit.

## Agreed scope decisions

| Decision | Choice | Reason |
| --- | --- | --- |
| Coverage | Clean up the existing scaffolding only. No repository for every Prisma model, no new feature modules. | `ISSUES.md` F1 says “replace the one-method repository template and placeholder entities; remove `as unknown as Record` casts”, and its acceptance is “each service builds and one repository test per service passes”. Seven services already have typed repositories. |
| Model-less entity stubs | Delete them. `entities/` mirrors Prisma models; value objects return with the endpoint issue that needs them. | `AGENTS.md` §Architecture: “Entities mirror Prisma models. No one-line placeholders”; §Documents and philosophy: “Prefer deleting a stale claim ... over keeping it 'for history'”. |
| Integration gate | `INTEGRATION_DATABASE_URL`-gated local run; no Postgres in PR CI (H2 owns full-stack CI). | Matches the existing `backend/test/integration/*.spec.ts` pattern; `ISSUES.md` H2: “ci: run full stack verification on main and nightly”. |

## TDD protocol for this issue

Every implementation change follows **Red → Green → Refactor**:

1. **Red** — add the smallest failing test that expresses the rule being enforced. Run it. Read the failure. It must name the exact file and the exact forbidden pattern; a connection error, a missing module or an unrelated failure is **not** a valid red.
2. **Green** — make the smallest code change that turns that test green. Do not change the test to make it pass. Do not implement a later cycle’s change early.
3. **Refactor** — after green, extract helpers, update docs/diagrams, and run the broader suite. Refactoring must not change behavior.

Because F1 fixes two **type-level** defects (an `unknown` signature and a `Record` cast), the red driver is a **static repository hygiene guard** (`backend/test/unit/repository-hygiene.spec.ts`). `ts-jest` runs with `isolatedModules`, so an ordinary spec cannot fail on a type-only defect. The guard reads the source and asserts the `AGENTS.md` rule directly; it is a real test, not a placeholder.

The **integration spec** (`backend/test/integration/repositories.spec.ts`) is the acceptance and regression net. The five already-typed repositories pass it immediately — that is expected. It is **characterization**, not artificial red. The hygiene guard carries the red for each defect.

TDD rules for the implementor:

- Test names use `F1 - <behavior>` because F1 has no SPEC id.
- Record the red output for each cycle in the PR description or the evidence log at the end of this file.
- One cycle at a time: do not delete files, edit modules, or add entities in a Red step.
- If a test passes immediately and it is not a characterization case, the test is not exercising the defect — stop and fix the test before changing code.
- Never delete or weaken a failing test to reach green.

## TDD cycle map

| Cycle | Red test | Green change | Refactor |
| --- | --- | --- | --- |
| 0. Baseline | None — record the existing gate | None | None |
| 1. S7 typed signature | `repository-hygiene.spec.ts`: “repositories do not return `unknown`” fails on `payment-analytics.repository.ts` | `findById(): Promise<ReconProjection \| null>` + fake signature | Keep `ReconProjectionEvent` as the event DTO |
| 2. S2 refund template | Same file: “repositories do not cast through `Record`” and “S2 does not own a refund repository” fail on `refund-request.repository.ts` | Delete the repository and its module wiring | Update the S2/S3 class diagrams |
| 3. Placeholder entities | Same file: “entities mirror Prisma models” fails on 38 files | Replace `VelocityBlock`, delete 37 stubs, add 11 model entities | Update the diagrams; leave value objects as design |
| 4. Acceptance | `repositories.spec.ts` — 7 real round-trips | All green after Cycles 1–3 | Documentation, `.env.example`, README, handbook |
| 5. Final gate | Full gate + integration + PlantUML | None | Tick `ISSUES.md` only after user confirmation |

## Step map (top-level view)

| Step | Files affected | Change type | Why | Basis |
| --- | --- | --- | --- | --- |
| 0. Pre-flight | None tracked; snapshot copies under `/tmp/opencode/f1-snapshot` | No tracked change (temporary addition outside the repo) | Protect a 37-file deletion, install per-service Prisma clients, migrate serially, record a green baseline | `AGENTS.md` §Change safety, §Commands, §Tests; `ISSUES.md` F1; `docs/deployment.md` §Migrations; `docs/engineering-handbook.md` §3, §9 |
| 1. Red 1 — S7 signature | `backend/test/unit/repository-hygiene.spec.ts` (add), `backend/test/integration/repositories.spec.ts` (add), `backend/package.json` (edit) | Addition + modification | Write the failing typed-signature guard and the seven-service acceptance net before touching the repository | `AGENTS.md` §Per-issue loop step 3, §Tests; `ISSUES.md` F1; `docs/design/class/design-patterns.md` §2 |
| 2. Green 1 — S7 | `payment-analytics.repository.ts`, `test/unit/s7-projection.spec.ts` | Modification | Type the last `unknown` repository signature; keep the fake compilable | `ISSUES.md` F1; `AGENTS.md` §Architecture; `docs/design/class/design-patterns.md` §2 |
| 3. Red 2 — S2 refund | `backend/test/unit/repository-hygiene.spec.ts` (extend) | Modification (test addition) | Express the cast ban and S2 refund ownership as failing tests before deleting code | `AGENTS.md` §Architecture, §Documents and philosophy; `ISSUES.md` F1; `docs/api/api-endpoints.md` §15 |
| 4. Green 2 — S2 | `refund-request.repository.ts` (delete), `account-ledger.module.ts` (edit) | Deletion + modification | Remove the one-method template and the `as unknown as Record` cast together with its wiring | `ISSUES.md` F1; `AGENTS.md` §Architecture; `docs/design/class/s2-accounts-wallet.puml`; `docs/api/api-endpoints.md` §15 |
| 5. Red 3 — entities | `backend/test/unit/repository-hygiene.spec.ts` (extend) | Modification (test addition) | Express “entities mirror Prisma models” as a failing test before deleting stubs | `AGENTS.md` §Architecture; `ISSUES.md` F1; `docs/design/class/*.puml` |
| 6. Green 3 — entities | 37 entity files (delete), `velocity-block.entity.ts` (replace), 11 entity files (add) | Deletion + replacement + addition | Delete model-less one-line stubs; add entities for models already exposed by repositories | `AGENTS.md` §Architecture, §Documents and philosophy; `ISSUES.md` F1; `docs/design/class/*.puml`; `docs/api/api-endpoints.md` §15 |
| 7. Refactor — docs | `docs/design/class/s2-accounts-wallet.puml` (edit), `s3-payment-processing.puml` (edit), `backend/.env.example` (add), `README.md` (add), `docs/engineering-handbook.md` (add); `ISSUES.md` unchanged | Modification + addition + deferred no-change | Make code, diagrams and runbook agree; do not tick F1 before acceptance | `AGENTS.md` §Documents and philosophy, §Marking progress; `docs/deployment.md` §Migrations; `docs/design/class/design-patterns.md` §2 |
| 8. Final gate | None (commands only) | No file change | Prove per-service builds, full gate, 7/7 integration cases, version pins and PlantUML syntax | `AGENTS.md` §Commands, §Done; `ISSUES.md` F1; `docs/engineering-handbook.md` §9; `scripts/verification/verify.sh` |

---

## Step 0 — Pre-flight and safety

### 0.1 Verify the worktree is clean
- **Files affected:** none (repository state only).
- **Change type:** No file change — verification step.
- **Why:** F1 deletes 37 files and rewires a Nest module. Starting on dirty work risks mixing unrelated edits into the slice and makes snapshot restore ambiguous.
- **Basis:** `AGENTS.md` §Change safety (“Never `git checkout -- .` while unrelated work is dirty”, “One move at a time”); `ISSUES.md` rules (“One issue = one vertical slice = one PR”); `AGENTS.md` §Guardrails (no commit/branch without confirmation).

### 0.2 Open the F1 branch/worktree after confirmation
- **Files affected:** none (git metadata only).
- **Change type:** No file change — git operation, user confirmation required.
- **Why:** Keeps the cleanup isolated so rollback is a branch/worktree switch rather than a hand edit.
- **Basis:** `AGENTS.md` §Change safety (“Rollback is a config flip plus a restore, not a hand edit”); `AGENTS.md` §Marking progress (no commit or progress tick without user confirmation); `ISSUES.md` rules.

### 0.3 Snapshot every file that will be edited or deleted
- **Files affected:** all files named in Steps 1–7; pre-edit copies and SHA-256 hashes written to `/tmp/opencode/f1-snapshot` (outside the tracked tree).
- **Change type:** Addition of temporary snapshot files; no tracked source change.
- **Why:** This is a multi-file move (37 entity deletions plus module rewiring). A hash/pre-edit copy allows exact restoration of only the recorded files if the run is interrupted.
- **Basis:** `AGENTS.md` §Change safety (“Before a multi-file move ... record a hash and a pre-edit copy of every file you will touch ... restore only recorded files”); `docs/how-to-read.md` §Source of truth order (`AGENTS.md` is authoritative for how work must be done).

### 0.4 Bootstrap toolchain, generated clients and schema
- **Files affected:** none tracked (`node_modules/`, generated Prisma clients and migrated Postgres are local state).
- **Change type:** No tracked file change — setup commands:
  ```bash
  devenv shell
  cd backend
  npm ci && npm --prefix platform ci && npm --prefix platform run build
  for app in apps/*; do (cd "$app" && npm ci && npx prisma generate) || exit 1; done
  npm run prisma:migrate:deploy
  ```
- **Why:** The repository has no installed modules in this shell, and the integration tests need all seven schemas migrated. Each service has its own generated Prisma client; migrations must be serialized because all services share `public._prisma_migrations`.
- **Basis:** `AGENTS.md` §Commands (“on NixOS run the backend commands inside `devenv shell` so Prisma resolves the Nix-provided query engine”); `AGENTS.md` §Architecture (“Apps never run migrations. Migration jobs are serialized ... concurrent jobs fail with `P1002`”); `docs/deployment.md` §Migrations and §Nix development (devenv); `docs/engineering-handbook.md` §3 PostgreSQL rules.

### 0.5 Capture the baseline gate and the existing test evidence
- **Files affected:** none.
- **Change type:** No file change — baseline commands:
  ```bash
  npm run format:check && npm run lint && npm run build && npm test -- --maxWorkers=2
  INTEGRATION_DATABASE_URL="$DATABASE_URL" npx jest --runInBand --testPathPattern test/integration
  ```
- **Why:** Establish that the current gate is green and record that the only repository test is the Proxy/cast unit test. TDD starts from a known-green baseline; a later failure must be attributable to the new red test, not to a pre-existing break.
- **Basis:** `AGENTS.md` §Per-issue loop step 3 (write the failing test first, confirm the failure reason); `AGENTS.md` §Tests (“A test that never failed is not evidence”); `docs/engineering-handbook.md` §9 Testing and definition of done; `ISSUES.md` F1 acceptance.

---

## Step 1 — RED 1: the S7 `unknown` signature

### 1.1 Add the repository hygiene guard with the first failing case
- **Files affected:** `backend/test/unit/repository-hygiene.spec.ts` (new).
- **Change type:** **Addition**.
- **Why:** The defect is type-only (`findById(): Promise<unknown>`); `ts-jest` with `isolatedModules` will not fail on it. A guard that reads `apps/*/src/**/repositories/*.ts` and asserts no `Promise<unknown>` return type is a real, deterministic failing test. It encodes the `AGENTS.md` rule instead of relying on a review note.
- **Basis:** `ISSUES.md` F1 (“remove ... placeholder entities; remove `as unknown as Record` casts” and typed repositories); `AGENTS.md` §Architecture (“Repositories are the only Prisma users”, “no `as unknown as Record` casts”); `AGENTS.md` §Tests (“Real tests only”); `docs/design/class/design-patterns.md` §2 (“Repository methods return domain types or Prisma model types only in the repository”); `backend/test/unit/spec-traceability.spec.ts` (existing precedent for a static guard test).

Suggested first case:

```ts
it('F1 - repositories do not return unknown', () => {
  const offenders = repositoryFiles().filter((file) =>
    /Promise<unknown>/.test(read(file)),
  );
  expect(offenders).toEqual([]);
});
```

### 1.2 Add the seven-service acceptance spec and the integration script
- **Files affected:** `backend/test/integration/repositories.spec.ts` (new), `backend/package.json` (scripts).
- **Change type:** **Addition** + **Modification** (add `test:integration`).
- **Why:** This is the acceptance/regression net required by the issue. It uses each service's real `PrismaService` and repository port on a migrated database. The five already-typed repositories are **expected to pass now** (characterization); the Red driver remains the hygiene guard. The script must fail loudly when `INTEGRATION_DATABASE_URL` is absent so “passed” cannot mean “skipped”.
- **Basis:** `ISSUES.md` F1 (“Tests: repository integration per service on migrated Postgres”); `AGENTS.md` §Tests (“Repository integration: real Postgres ... migrated schema”); `AGENTS.md` §Per-issue loop step 3/5; `backend/test/integration/lease.spec.ts` and `refund-recovery.spec.ts` (existing pattern); `docs/engineering-handbook.md` §3 (one database, one schema per service).

Test matrix (same as the accepted plan):

| Service | Repository | Round-trip |
| --- | --- | --- |
| S1 | `PrismaSessionRepository` | create parent `user`, then `session`; `findById`/`findMany` by `id` |
| S2 | `PrismaCustomerRepository` | unique phone; `findById` by `customerId` |
| S3 | `PrismaOutboxEventRepository` | create → `findPending` → `markPublished`; assert `PUBLISHED` |
| S4 | `PrismaLimitRuleRepository` | unique `(verificationTier, version)`; `findById` by `limitRuleId` |
| S5 | `PrismaBillerRepository` | unique `code`; `findById` and `findByCode` |
| S6 | `PrismaNotificationTaskRepository` | unique `dedupKey`; `findById` by `notificationId` |
| S7 | `PrismaSettlementRecordRepository` | unique `(billerId, businessDate, fileName)`; `findById` by `settlementRecordId` |

Script:

```json
"test:integration": "test -n \"$INTEGRATION_DATABASE_URL\" || (echo 'INTEGRATION_DATABASE_URL is required' >&2; exit 1); NODE_OPTIONS=--experimental-vm-modules jest --runInBand --testPathPattern test/integration"
```

### 1.3 Run Red 1 and record the exact failure
- **Files affected:** none.
- **Change type:** No file change — command:
  ```bash
  npm test -- --testPathPattern repository-hygiene
  INTEGRATION_DATABASE_URL="$DATABASE_URL" npm run test:integration
  ```
- **Why:** Confirms the red is the intended one: the hygiene case must fail naming `apps/s7-reconciliation/src/admin-analytics/repositories/payment-analytics.repository.ts` and `Promise<unknown>`. The integration suite should pass 7/7 (characterization). If the hygiene test fails for a path/glob/parse reason, fix the test **before** changing the repository.
- **Basis:** `AGENTS.md` §Per-issue loop step 3 (“Confirm they fail for the right reason”); `AGENTS.md` §Tests.

---

## Step 2 — GREEN 1: type the S7 repository

### 2.1 Change the S7 port and implementation
- **Files affected:** `backend/apps/s7-reconciliation/src/admin-analytics/repositories/payment-analytics.repository.ts`.
- **Change type:** **Modification** (`findById(id): Promise<unknown>` → `Promise<ReconProjection | null>`, import `ReconProjection` as a type; optionally add an explicit `select` to `findRange` so its declared event DTO matches the row).
- **Why:** The Prisma call already returns a typed row; only the port erased it. This is the minimal change that turns Red 1 green without altering behavior.
- **Basis:** `AGENTS.md` §Per-issue loop step 4 (“Extend the repository port and its Prisma implementation”); `AGENTS.md` §Architecture (“Repositories are the only Prisma users. Services depend on ports”); `docs/design/class/design-patterns.md` §2; `docs/design/class/s7-admin-analytics.puml` (the reader reads its own projection); `AGENTS.md` §Communication (read models are event-fed projections in the reader's schema).

### 2.2 Keep the S7 fake compilable
- **Files affected:** `backend/test/unit/s7-projection.spec.ts`.
- **Change type:** **Modification** (fake `findById(): Promise<unknown>` → `Promise<ReconProjection | null>`, import the type; adjust `findRange` only if its real signature changed).
- **Why:** A subclass must satisfy the newly typed abstract port. This is the smallest test-side adjustment required by the green change; it does not add or remove assertions.
- **Basis:** `docs/design/class/design-patterns.md` §2 (“Unit tests use small fakes”); `AGENTS.md` §Tests (no fake success).

### 2.3 Run Green 1
- **Files affected:** none.
- **Change type:** No file change — commands:
  ```bash
  npm test -- --testPathPattern 'repository-hygiene|s7-projection'
  (cd backend && npm --prefix apps/s7-reconciliation run build)
  ```
- **Why:** Proves the first cycle is green in isolation before starting the next red. The hygiene suite may still be red for later cases (S2 and entities); that is expected and must not be “fixed” early.
- **Basis:** `AGENTS.md` §Per-issue loop step 5 (“Run that service's tests, lint and build”); `AGENTS.md` §Commands.

---

## Step 3 — RED 2: the S2 one-method refund template

### 3.1 Extend the hygiene guard with the cast and ownership cases
- **Files affected:** `backend/test/unit/repository-hygiene.spec.ts`.
- **Change type:** **Modification** (add two failing cases).
- **Why:** These are the exact defects the issue names: an `as unknown as Record` cast and a repository for a table S2 does not own. The test is written before the deletion so the deletion is goal-directed, not speculative.
- **Basis:** `ISSUES.md` F1 (“replace the one-method repository template ... remove `as unknown as Record` casts”); `AGENTS.md` §Architecture (“no `as unknown as Record` casts”, “never another service's tables”); `docs/api/api-endpoints.md` §15 (“S3 owns every refund route. S2 serves only the internal ledger credit step”); `docs/design/class/s2-accounts-wallet.puml` note (refund lifecycle moved to S3).

Suggested cases:

```ts
it('F1 - repositories do not cast through Record', () => {
  const offenders = repositoryFiles().filter((file) =>
    /as unknown as Record/.test(read(file)),
  );
  expect(offenders).toEqual([]);
});

it('F1 - S2 does not own a refund repository', () => {
  const offenders = repositoryFiles('s2-account-ledger').filter((file) =>
    /refundRequest|refund-request/i.test(read(file)),
  );
  expect(offenders).toEqual([]);
});
```

### 3.2 Run Red 2 and record the exact failure
- **Files affected:** none.
- **Change type:** No file change — command:
  `npm test -- --testPathPattern repository-hygiene`.
- **Why:** Confirms both new cases fail naming `backend/apps/s2-account-ledger/src/account-ledger/repositories/refund-request.repository.ts`. A failure naming an unrelated file is the wrong reason; fix the test first.
- **Basis:** `AGENTS.md` §Per-issue loop step 3; `AGENTS.md` §Tests.

---

## Step 4 — GREEN 2: delete the S2 refund repository and its wiring

### 4.1 Delete the repository
- **Files affected:** `backend/apps/s2-account-ledger/src/account-ledger/repositories/refund-request.repository.ts`.
- **Change type:** **Deletion**.
- **Why:** It is the one-method template with `Promise<unknown>` and an `as unknown as Record` cast over a model that does not exist in `s2_account`; it always returned `null`. Nothing uses it. Deleting is the minimal green change for both Red 2 cases.
- **Basis:** `ISSUES.md` F1; `AGENTS.md` §Architecture; `docs/api/api-endpoints.md` §15; `docs/architecture/diagrams-and-design.md` S2/S3 ownership table; `docs/design/class/s2-accounts-wallet.puml` note.

### 4.2 Remove the module wiring
- **Files affected:** `backend/apps/s2-account-ledger/src/account-ledger/account-ledger.module.ts`.
- **Change type:** **Modification** (remove two imports, the `RefundRequestRepository` provider and `PrismaRefundRequestRepository`, and the export).
- **Why:** A deleted port can no longer be provided or exported. `RefundService` and `RefundEligibilityPolicy` are stubs and do not inject it; the internal credit route stays `501`.
- **Basis:** `AGENTS.md` §Architecture (normal Nest module layout; services depend on ports); `AGENTS.md` §Per-issue loop step 5 (“Wire the feature module”); `AGENTS.md` §Guardrails (“Untouched routes keep returning `501` problem+json”); `ISSUES.md` S2-4/S3-4 remain open.

### 4.3 Run Green 2
- **Files affected:** none.
- **Change type:** No file change — commands:
  ```bash
  npm test -- --testPathPattern repository-hygiene
  (cd backend && npm --prefix apps/s2-account-ledger run build)
  ```
- **Why:** Proves the cast and S2-ownership cases are green and S2 still builds after the provider removal. The entity case is still red by design.
- **Basis:** `AGENTS.md` §Per-issue loop step 5; `AGENTS.md` §Commands.

---

## Step 5 — RED 3: the placeholder entities

### 5.1 Extend the hygiene guard with the entity rule
- **Files affected:** `backend/test/unit/repository-hygiene.spec.ts`.
- **Change type:** **Modification** (add the failing entity case).
- **Why:** All 38 `id!: string` files violate the explicit `AGENTS.md` rule. Writing the guard first forces the deletion/replacement list to be exact and prevents a partial cleanup from claiming success.
- **Basis:** `AGENTS.md` §Architecture (“Entities mirror Prisma models. No one-line placeholders”); `ISSUES.md` F1 (“replace ... placeholder entities”); `docs/design/class/*.puml` (the stubs are value objects/DTOs, not persisted entities); `AGENTS.md` §Documents and philosophy (“Prefer deleting a stale claim ... over keeping it 'for history'”).

Suggested case:

```ts
it('F1 - entities mirror Prisma models', () => {
  const offenders = entityFiles().filter((file) => {
    const text = read(file);
    return /id!: string/.test(text) || !text.includes("from '@prisma/client'");
  });
  expect(offenders).toEqual([]);
});
```

### 5.2 Run Red 3 and record the exact failure
- **Files affected:** none.
- **Change type:** No file change — command:
  `npm test -- --testPathPattern repository-hygiene`.
- **Why:** Confirms the case lists the 38 placeholder files and nothing else. A missing file, an unreadable glob or an unrelated error is not a valid red.
- **Basis:** `AGENTS.md` §Per-issue loop step 3; `AGENTS.md` §Tests.

---

## Step 6 — GREEN 3: replace, delete and add entities

### 6.1 Replace the one model-backed stub
- **Files affected:** `backend/apps/s4-fraud-risk/src/fraud-checks/entities/velocity-block.entity.ts`.
- **Change type:** **Replacement** (delete `export class VelocityBlock { id!: string; }`, add `export type { VelocityBlock } from '@prisma/client';`).
- **Why:** It is the only placeholder with a matching Prisma model. The re-export is the established pattern in the other 20 model entities and is the minimal green change for that file.
- **Basis:** `AGENTS.md` §Architecture; `ISSUES.md` F1; `docs/design/class/s4-fraud-checks.puml` (`VelocityBlock <<entity>>`); `docs/engineering-handbook.md` §3.

### 6.2 Delete the 37 model-less stubs
- **Files affected:** all deletions listed below.
  - S1 `auth-rbac/entities/`: `auth-principal.entity.ts`, `credentials.entity.ts`, `otp-challenge.entity.ts`, `step-up-token.entity.ts`, `token-pair.entity.ts`
  - S1 `webhook-ingress/entities/`: `biller-event.entity.ts`, `callback-acknowledgement.entity.ts`, `callback-envelope.entity.ts`, `verified-callback.entity.ts`
  - S2 `account-ledger/entities/`: `money.entity.ts`, `refund-record.entity.ts`, `refund-request.entity.ts`, `top-up.entity.ts`, `wallet-balance.entity.ts`, `wallet-transaction.entity.ts`
  - S2 `audit-trail/entities/`: `audit-actor.entity.ts`, `audit-entity.entity.ts`
  - S3 `payments/entities/`: `payment-event.entity.ts`
  - S4 `fraud-checks/entities/`: `filter-result.entity.ts`, `fraud-decision.entity.ts`, `payment-context.entity.ts`
  - S5 `biller-catalog/entities/`: `biller-descriptor.entity.ts`
  - S5 `biller-integration/entities/`: `batch-result-row.entity.ts`, `circuit-breaker.entity.ts`, `guarded-call.entity.ts`
  - S6 `notifications/entities/`: `gateway-result.entity.ts`, `notification-data.entity.ts`, `notification-message.entity.ts`, `notification-template.entity.ts`
  - S6 `outbox/entities/`: `outbox-event-view.entity.ts`
  - S7 `admin-analytics/entities/`: `daily-totals.entity.ts`, `payment-analytics-row.entity.ts`, `payment-snapshot.entity.ts`
  - S7 `reconciliation/entities/`: `reconciliation-report.entity.ts`, `settlement.entity.ts`, `settlement-file.entity.ts`, `settlement-line.entity.ts`
  - Prefixes: `backend/apps/s1-access-security/src/`, `backend/apps/s2-account-ledger/src/`, `backend/apps/s3-payment-orchestration/src/`, `backend/apps/s4-fraud-risk/src/`, `backend/apps/s5-biller-integration/src/`, `backend/apps/s6-notification/src/`, `backend/apps/s7-reconciliation/src/` respectively.
- **Change type:** **Deletion** (37 files).
- **Why:** None maps to a Prisma model and nothing imports them. They are value objects/DTOs/read models from the class diagrams; the one-line stubs are exactly what the repository guide forbids. S2's refund stubs are also stale because S3 owns refunds. Git keeps the history.
- **Basis:** `AGENTS.md` §Architecture, §Documents and philosophy; `ISSUES.md` F1; the class diagrams listed in Step 7 (each stub is `<<value object>>`, `<<dto>>`, `<<enumeration>>`, or a view); `docs/api/api-endpoints.md` §15.

### 6.3 Add entities for models already read or returned by repositories
- **Files affected:** additions below, each containing `export type { Model } from '@prisma/client';`.
  - `backend/apps/s1-access-security/src/auth-rbac/entities/session.entity.ts` → `Session`
  - `backend/apps/s1-access-security/src/ownership/entities/service-lease.entity.ts` → `ServiceLease`
  - `backend/apps/s3-payment-orchestration/src/outbox/entities/outbox-event.entity.ts` → `OutboxEvent`
  - `backend/apps/s3-payment-orchestration/src/payments/entities/refund-request.entity.ts` → `RefundRequest`
  - `backend/apps/s3-payment-orchestration/src/payments/entities/refund-record.entity.ts` → `RefundRecord`
  - `backend/apps/s3-payment-orchestration/src/payments/entities/saga-instance.entity.ts` → `SagaInstance`
  - `backend/apps/s3-payment-orchestration/src/payments/entities/saga-step.entity.ts` → `SagaStep`
  - `backend/apps/s5-biller-integration/src/outbox/entities/outbox-event.entity.ts` → `OutboxEvent`
  - `backend/apps/s6-notification/src/notifications/entities/processed-event.entity.ts` → `ProcessedEvent`
  - `backend/apps/s7-reconciliation/src/admin-analytics/entities/recon-projection.entity.ts` → `ReconProjection`
  - `backend/apps/s7-reconciliation/src/reconciliation/entities/processed-event.entity.ts` → `ProcessedEvent`
- **Change type:** **Addition** (11 files; `ownership/entities/` and S3 `outbox/entities/` are new folders).
- **Why:** The guard requires every entity file to be a Prisma re-export. These are the models the existing repositories return or read; adding them keeps `entities/` honest without inventing feature modules for models no endpoint uses.
- **Basis:** `AGENTS.md` §Architecture (normal feature layout; entities mirror models); `AGENTS.md` §Documents and philosophy (one schema, one writer); `docs/api/api-endpoints.md` §15 (S3 owns refunds); `docs/design/class/design-patterns.md` §2; `docs/design/class/s3-payment-processing.puml`.

### 6.4 Run Green 3
- **Files affected:** none.
- **Change type:** No file change — command:
  `npm test -- --testPathPattern repository-hygiene`.
- **Why:** The entity case must now be green with no offenders; the repository cases remain green. This closes the last Red.
- **Basis:** `AGENTS.md` §Per-issue loop step 3/5; `AGENTS.md` §Tests.

### 6.5 Verify no source imports a deleted entity
- **Files affected:** none — grep over `backend/apps/*/src` for the deleted class names and `entities` imports.
- **Change type:** No file change — audit.
- **Why:** Deleting 37 files must not break a build. If an import appears, stop and restore from the snapshot instead of forcing the deletion.
- **Basis:** `AGENTS.md` §Done (“each service builds”); `ISSUES.md` F1 acceptance; `AGENTS.md` §Change safety.

---

## Step 7 — REFACTOR: documents follow the ownership correction

Refactor in TDD means “keep tests green while improving structure/docs”. After each document edit, re-run the guard and the affected service build; no behavior change is allowed.

### 7.1 Update the S2 class diagram
- **Files affected:** `docs/design/class/s2-accounts-wallet.puml`.
- **Change type:** **Modification** (remove the `RefundRequestRepository` port and `PrismaRefundRequestRepository` class; replace the “pre-move shape until S3-4 lands” note with a statement that S2 exposes no refund repository and only posts the ledger credit keyed by `refundRequestId`; remove the S2 `RefundRequest`/`RefundRecord` entity classes).
- **Why:** The deleted code makes the old port a stale claim. The diagram must match the ownership the code now enforces.
- **Basis:** `AGENTS.md` §Documents and philosophy (“never leave two documents disagreeing”); `docs/how-to-read.md` §Source of truth order; `docs/api/api-endpoints.md` §15; `docs/architecture/diagrams-and-design.md` S2/S3 table; `docs/design/class/s2-accounts-wallet.puml` note.

### 7.2 Add the refund entities to the S3 class diagram
- **Files affected:** `docs/design/class/s3-payment-processing.puml`.
- **Change type:** **Addition** of two `<<entity>>` classes (`RefundRequest`, `RefundRecord`) with the fields from the S3 Prisma schema.
- **Why:** Ownership is S3 and Step 6.3 adds the typed S3 entities; the diagram must show them where the schema and repositories live.
- **Basis:** `AGENTS.md` §Documents and philosophy (“Class shape: `docs/design/class/*.puml`”); `docs/how-to-read.md` §Diagram map; `docs/api/api-endpoints.md` §15–17; `backend/apps/s3-payment-orchestration/prisma/schema.prisma`.

### 7.3 Leave value objects in the diagrams
- **Files affected:** all other `docs/design/class/*.puml` — unchanged.
- **Change type:** No change (decision recorded).
- **Why:** The diagrams are design for future value objects; only the one-line code placeholders were stale. Removing the design classes would lose specified shape without an endpoint issue to implement them.
- **Basis:** `AGENTS.md` §Mission (“Class shape: `docs/design/class/*.puml`”); `docs/how-to-read.md` §Source of truth order; `ISSUES.md` rules (“Do not implement endpoints no issue asks for”).

### 7.4 Document the integration database URL
- **Files affected:** `backend/.env.example`.
- **Change type:** **Addition** (commented `INTEGRATION_DATABASE_URL=postgresql://paylink:paylink@localhost:5432/paylink`).
- **Why:** Developers need the exact variable the new script requires; it is a local example with no secret.
- **Basis:** `AGENTS.md` §Guardrails (“No secrets in tracked files”); `docs/deployment.md` §Environment; `docs/engineering-handbook.md` §9 (never commit `.env`).

### 7.5 Document how to run the integration suite
- **Files affected:** `README.md`.
- **Change type:** **Addition** to the test section:
  ```bash
  npm run prisma:migrate:deploy
  INTEGRATION_DATABASE_URL="$DATABASE_URL" npm run test:integration
  ```
  with a note that all seven services must be migrated first because they share `public._prisma_migrations`.
- **Why:** Makes acceptance reproducible; without the migration step the tests fail for the wrong reason, and without the URL they skip.
- **Basis:** `AGENTS.md` §Commands and §Architecture; `docs/deployment.md` §Migrations; `docs/how-to-read.md` §Start by goal; `ISSUES.md` F1 acceptance.

### 7.6 Record the repository/entity policy
- **Files affected:** `docs/engineering-handbook.md` §3 PostgreSQL rules (short paragraph).
- **Change type:** **Addition**.
- **Why:** States the rule the new guard enforces — entities are Prisma type re-exports, repositories are the only Prisma users, no `unknown`/cast repository signatures, integration tests run on a migrated schema — so the next issue does not reintroduce placeholders.
- **Basis:** `AGENTS.md` §Architecture and §Tests; `docs/engineering-handbook.md` §3; `docs/design/class/design-patterns.md` §2; `ISSUES.md` F1.

### 7.7 Do not tick F1 yet
- **Files affected:** `ISSUES.md` — no change during implementation.
- **Change type:** No change (deferred decision).
- **Why:** A tick is valid only after the full gate and integration run pass and the user confirms. F1 is a chore, so no endpoint SPEC row becomes `implemented`; routes stay `501`.
- **Basis:** `AGENTS.md` §Marking progress (“Tick `[x]` only when the issue's checks pass in full and the change is part of an accepted commit”); `ISSUES.md` rules; `AGENTS.md` §Guardrails (“Untouched routes keep returning `501` problem+json”).

---

## Step 8 — Final verification

### 8.1 Full gate
- **Files affected:** none.
- **Change type:** No file change — command:
  `npm run format:check && npm run lint && npm run build && npm test -- --maxWorkers=2`.
- **Why:** Proves all seven services build and unit/contract suites stay green; the integration spec skips without the URL by design.
- **Basis:** `AGENTS.md` §Commands and §Done; `ISSUES.md` F1 (“each service builds”); `docs/engineering-handbook.md` §9.

### 8.2 Real repository integration run
- **Files affected:** none (test execution only).
- **Change type:** No file change — command:
  `INTEGRATION_DATABASE_URL="$DATABASE_URL" npm run test:integration`.
- **Why:** This is the acceptance evidence: seven F1 round-trips plus the existing integration specs, with zero skipped.
- **Basis:** `ISSUES.md` F1 acceptance and test line; `AGENTS.md` §Tests; `backend/test/integration/*.spec.ts`.

### 8.3 Version pins and PlantUML validation
- **Files affected:** none (checks only; the changed diagrams are `s2-accounts-wallet.puml` and `s3-payment-processing.puml`).
- **Change type:** No file change — commands:
  ```bash
  node scripts/check-versions.mjs
  plantuml -checkonly docs/design/class/s2-accounts-wallet.puml docs/design/class/s3-payment-processing.puml
  ```
  (`./scripts/verification/verify.sh` skips the diagram check when `plantuml` is unavailable.)
- **Why:** Document changes must be syntax-checked; F1 changes no dependency versions, so the pin check should stay green.
- **Basis:** `AGENTS.md` §Documents and philosophy (“Format Markdown and validate PlantUML when documents changed”); `docs/engineering-handbook.md` §9; `scripts/verification/verify.sh`.

### 8.4 Per-service builds
- **Files affected:** none.
- **Change type:** No file change — command:
  `for app in apps/*; do npm --prefix "$app" run build || exit 1; done`.
- **Why:** The acceptance criterion is per-service buildability with each service's own generated Prisma client, not only the root build.
- **Basis:** `ISSUES.md` F1 (“each service builds”); `AGENTS.md` §Architecture (one package/lockfile/schema per service); `AGENTS.md` §Commands.

### 8.5 Record the red-green evidence
- **Files affected:** none (PR description or the evidence log below).
- **Change type:** No file change — documentation of the run.
- **Why:** TDD requires evidence that each test failed for the right reason before the change. Record the failing file/pattern for each cycle and the green command that closed it.
- **Basis:** `AGENTS.md` §Tests (“A test that never failed is not evidence”); `AGENTS.md` §Per-issue loop step 3; `docs/engineering-handbook.md` §9.

---

## Definition of done

- No `as unknown as Record` and no repository `Promise<unknown>` remain in `backend/apps/*/src`.
- The S2 refund repository and its module wiring are gone; S3 owns the refund entities.
- All 37 model-less entity stubs are deleted, the one model-backed stub is a Prisma type re-export, and 11 entity files are added for repository-backed models.
- `backend/test/unit/repositories.spec.ts` is replaced by `backend/test/integration/repositories.spec.ts` with one real Postgres round-trip per service.
- `backend/test/unit/repository-hygiene.spec.ts` is green and covers all four rules: no `Record` cast, no `unknown` repository return, no S2 refund repository, entities mirror Prisma models.
- Design diagrams, handbook, README and `.env.example` match the code; no endpoint SPEC row changes and all untouched routes still return `501`.
- Steps 8.1–8.4 pass, then the user is asked to confirm before `ISSUES.md` F1 is ticked.

## TDD evidence log (fill during implementation)

Executed on 2026-12-13. Baseline gate run at 10:35 on a migrated Postgres 16
container; each Red was read before changing code.

| Cycle | Red command | Red failure (file + pattern) | Green command | Green result |
| --- | --- | --- | --- | --- |
| 0. Baseline | full gate | n/a | full gate | pass: 176 passed / 9 skipped (28 suites); integration 9/9 |
| 1. S2 template | `npm test -- --testPathPattern repository-hygiene` | `apps/s2-account-ledger/src/account-ledger/repositories/refund-request.repository.ts` + `as unknown as Record` / `refundRequest` (both cases) | targeted hygiene + S2 build | 2/2 pass, S2 builds |
| 2. S7 unknown | same | `apps/s7-reconciliation/src/admin-analytics/repositories/payment-analytics.repository.ts` + `Promise<unknown>` (only offender) | targeted hygiene + s7 build | 4/4 pass, S7 builds |
| 3. Entities | same | 38 files + `id!: string` | targeted hygiene | 4/4 pass |
| 4. Acceptance | `npm run test:integration` | n/a (characterization) | `npm run test:integration` | 16 passed / 0 skipped (7 F1 + 9 existing) |
| 5. Final | full gate + puml | n/a | full gate + puml | pass: 173 passed / 16 skipped; format, lint, build, versions, PlantUML |

Deviations from the plan, and why:

1. **Cycle order swapped (S2 refund before S7 signature).** The S2
   `refund-request.repository.ts` was also a `Promise<unknown>` offender, so
   fixing only S7 could not turn the "no `unknown`" case green. Deleting the S2
   template first made each Red name exactly one file. The final guard state is
   identical to the plan.
2. **`test:integration` guard fixed.** The plan's
   `test -n "$URL" || (echo ...; exit 1); jest ...` runs `jest` in every case,
   because the parentheses create a subshell and the trailing `;` continues. It
   now uses a brace group (`|| { ...; exit 1; }`), verified to exit 1 without
   `INTEGRATION_DATABASE_URL`.
3. **Bootstrap flags.** The shell has Node 26, while the repo pins Node 24 with
   `engine-strict=true`; installs used `npm ci --engine-strict=false`. No tracked
   file changed for this.

## Basis index

- `AGENTS.md` — §Mission; §Documents and philosophy; §Architecture; §Per-issue loop (steps 3, 4, 5, 9, 11); §Tests; §Change safety; §Communication; §Marking progress; §Guardrails; §Commands; §Done.
- `ISSUES.md` — rules; F1 acceptance/test line; S1-3, S2-4, S3-4; H2.
- `docs/how-to-read.md` — §Source of truth order; §Diagram map; §Start by goal.
- `docs/engineering-handbook.md` — §3 PostgreSQL rules; §9 Testing and definition of done.
- `docs/deployment.md` — §Environment; §Migrations; §Nix development (devenv).
- `docs/design/class/design-patterns.md` — §1 Schema-per-service; §2 Ports & Adapters with Repository; §10 Saga; §14 Transaction retry.
- `docs/design/class/*.puml` — S1/S2/S3/S4/S5/S6/S7 class diagrams (entity and value-object shape; refund ownership note).
- `docs/api/api-endpoints.md` — §15–17 refund routes; §2.x role and idempotency rules (consulted; no HTTP contract change).
- `docs/architecture/diagrams-and-design.md` — S2/S3 subsystem ownership table.
- `backend/test/integration/lease.spec.ts`, `backend/test/integration/refund-recovery.spec.ts` — existing integration pattern; the per-service Prisma schemas define the model/PK mapping used by the tests and new entity files.
