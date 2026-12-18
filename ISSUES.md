# Issues

Progress checklist for the endpoint phase. `[ ]` = open, `[x]` = done and
confirmed.

Rules:

- GitHub issues are the task source. This file mirrors them as a checklist so an
  agent knows what is done and what is not.
- Mark `[x]` only when the acceptance criteria pass **and** the user confirmed.
  Never mark on partial checks.
- When an endpoint issue is done, also set its row in
  `backend/apps/<service>/SPEC.md` to `implemented` with the test file path.
- One issue = one vertical slice = one PR.

## Foundation

- [x] **F0 `docs(agents): write AGENTS.md`** - repo-root guide: mission, issue
      source, architecture, loop, tests, role integrity, guardrails.
      Done when the guide matches the current repo.
      Tests: reviewed against `README.md` and `docs/engineering-handbook.md`.
- [x] **F1 `chore(backend): generate typed repositories and entities from Prisma schema`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/7))
  - replace the one-method repository template and placeholder entities; remove
    `as unknown as Record` casts.
    Done when each service builds and one repository test per service passes.
    Tests: repository integration per service on migrated Postgres.
- [x] **F2 `feat(auth): enforce authentication and role policy per route`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/8))
  - global guard in S1, `@Public()` for health and the TopUpNet webhook, roles
    from `docs/api/api-endpoints.md`.
    Done when business routes return 401 problem+json without a token.
    Tests: unauthenticated 401, public routes reachable, role matrix per route.
    SPEC `S1-RBAC-01`.
- [ ] **F3 `test: add per-service harness with mocked Prisma`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/9))
  - testing module plus one spec per controller.
    Done when all 44 routes have at least two tests.
    Tests: harness spec booting each service.
- [x] **F4 `feat(db): immutable role records with scoped database roles`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/10))
  - scoped Postgres roles, column privileges or trigger, append-only history,
    audit in the same transaction.
    Done when an update attempt fails and history shows the change.
    Tests: update rejected, history appended, audit written atomically.
    SPEC S2-ROLE-01.
- [ ] **F5 `feat(platform): cross-service HTTP adapters`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/11))
  - timeout, bounded retry, circuit breaker; fakes in tests.
    Done when S3→S4→S2 runs against a fake server.
    Tests: timeout, retry cap, breaker open/close.
- [x] **F6 `feat(outbox): relay and idempotent consumer base`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/12))
  - relay, consumer deduplicating by `event_id`, retry and dead-letter.
    Done when a duplicate delivery has one effect.
    Tests: duplicate, retry, dead-letter.
    Evidence: `backend/test/unit/outbox-relay.spec.ts` (relay, retry, FAILED cap, backoff),
    `backend/test/unit/notification-consumer.spec.ts` and
    `backend/test/unit/s6-otp-consumer.spec.ts` (duplicate delivery is one effect,
    retry, dead-letter). Postgres cases: `backend/test/integration/s6-otp-notification.spec.ts`.
- [x] **F7 `docs(spec): write SPEC.md for each service`**
  - 44 endpoint sections from OpenAPI with ids, FRs, routes, errors and a
    traceability table.
    Done when every operation has a SPEC entry.
    Tests: F8.
- [x] **F8 `test: enforce SPEC traceability and coverage`**
  - fail when an implemented operation lacks a SPEC entry or a test reference.
    Done when CI runs it.
    Tests: `backend/test/unit/spec-traceability.spec.ts`.
- [x] **F9 `docs: align gateway story, API host and Portainer profile`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/13))
  - resolve the contradictions: S1-as-gateway mapping, one API base URL,
    Portainer optional.
    Done when no doc disagrees with another.
- [x] **F10 `chore(db): remove unused HealthProbe model`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/14))
  - Model dropped from the S2 schema; forward migration
    `20261211000004_s2_drop_health_probe`. No endpoint reads it.

## S1 access & security

- [x] **S1-1 `feat(s1): implement login, OTP verify, refresh and logout`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/15))
  - SPEC `S1-AUTH-01`, `S1-AUTH-02`, `S1-AUTH-03`, `S1-AUTH-04`.
    Done when refresh is single-use and logout revokes.
    Tests: every success and error in those SPEC sections.
- [x] **S1-2 `feat(s1): implement step-up and me`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/16))
  - SPEC `S1-AUTH-05`, `S1-AUTH-06`, `S1-AUTH-07`.
    Done when a missing or reused step-up token is rejected and the step-up OTP has an issuing endpoint.
- [x] **S1-3 `feat(s1): implement TopUpNet webhook intake`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/17))
  - SPEC `S1-HOOK-01`. Verify raw-body signature, timestamp, nonce; durable
    intake + outbox in one transaction; 200 means intake.
    Done when a duplicate is a no-op and a bad signature is 401.

## S2 account & ledger

- [x] **S2-1 `feat(s2): implement customer registration and tier upgrade`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/18))
  - SPEC `S2-WALLET-01`, `S2-WALLET-02`. Done when the tier change is audited.
- [ ] **S2-2 `feat(s2): implement wallet balance, history and top-up`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/19))
  - SPEC `S2-WALLET-03`, `S2-WALLET-04`, `S2-WALLET-05`. Done when money stays a decimal
    string and a failed top-up changes no balance.
- [ ] **S2-3 `feat(s2): implement account block and unblock`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/20))
  - SPEC `S2-WALLET-06`, `S2-WALLET-07`. Done when a blocked account cannot
    transact.
- [ ] **S2-4 `feat(s2): implement audit search and detail`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/21))
  - SPEC `S2-AUDIT-01`, `S2-AUDIT-02`. Done when PII is redacted.
- [ ] **S2-5 `feat(s2): add customer and wallet lookup endpoints`**
  - SPEC `S2-WALLET-08`, `S2-WALLET-09`. Done when a picker can resolve a customer and wallet without raw UUID entry and an agent cannot enumerate accounts.

## S3 payment orchestration

- [x] **S3-1 `feat(s3): implement bill inquiry and payment creation`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/22))
  - SPEC `S3-PAY-01`, `S3-PAY-03`. Done when a retry returns the stored
    response with no double debit.
- [x] **S3-2 `feat(s3): implement payment search, detail and history`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/23))
  - SPEC `S3-PAY-02`, `S3-PAY-04`, `S3-PAY-05`. Done when an actor sees only
    payments it may see.
- [x] **S3-3 `feat(s3): implement fee rule and promotion admin endpoints`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/24))
  - SPEC `S3-FEE-01`, `S3-FEE-02`, `S3-FEE-03`, `S3-FEE-04`, `S3-FEE-05`. Done when an overlapping rule is versioned
    deterministically.
- [x] **S3-4 `feat(s3): implement refund request, approve and reject`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/25))
  - SPEC `S3-REF-01`, `S3-REF-02`, `S3-REF-03`. Done when only a refundable payment
    can be requested and a decision is idempotent.
- [x] **S3-5 `feat(s3): resolve Unknown payments with evidence`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/26))
  - SPEC `S3-UNKNOWN-01`. Done when only `Unknown` resolves and the ledger decides the outcome.

## S4 fraud & risk

- [x] **S4-1 `feat(s4): implement limit rule admin endpoints`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/27))
  - SPEC `S4-FRAUD-01`, `S4-FRAUD-02`. Done when a new rule applies to the
    next check without restart.

## S5 biller integration

- [ ] **S5-1 `feat(s5): implement biller listing and service fields`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/28))
  - SPEC `S5-CATALOG-01`, `S5-CATALOG-02`. Done when unknown billers return
    404 problem+json.
- [ ] **S5-2 `feat(s5): implement biller admin create, update and disable`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/29))
  - SPEC `S5-CATALOG-03`, `S5-CATALOG-04`, `S5-CATALOG-05`. Done when disabling hides the
    biller from public listing.

## S6 notification

- [x] **S6-1 `feat(s6): implement notification list and detail`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/30))
  - SPEC `S6-NOTIFY-01`, `S6-NOTIFY-02`. Done when deliveries are redacted
    and paginated.

## S7 reconciliation

- [x] **S7-1 `feat(s7): implement reconciliation reports and discrepancies`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/31))
  - SPEC `S7-RECON-01`, `S7-RECON-02`, `S7-RECON-03`. Done when filters match the OpenAPI
    parameters.
- [x] **S7-2 `feat(s7): implement daily totals analytics`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/32))
  - SPEC `S7-ANALYTICS-01`. Done when the Cairo business-day boundary is
    applied.

## Hardening

- [x] **H1 `test: route contract for all 44 endpoints against OpenAPI`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/33))
  - keep the existing contract test as the gate.
  - Evidence: `backend/test/unit/route-contract.spec.ts` checks every documented
    operation, its exact method/path pair and owning service;
    `backend/test/unit/route-policy.spec.ts` pins the contract at 44 operations.
- [ ] **H2 `ci: run full stack verification on main and nightly`** ([issue](https://github.com/DuckDuckOrg/Paylink/issues/34))
  - PRs check config; `main` and nightly boot the stack.
    Done when a broken image fails on `main`.
