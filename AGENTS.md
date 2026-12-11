# AGENTS.md

How to work in this repository. Read the assigned issue first; it is the task.

## Mission

Seven independently deployable Nest services live under `backend/apps/`. The 42
documented endpoints exist as RFC 7807 `501` stubs. Implement them without
changing the HTTP contract.

Money is ACID inside one service. Cross-service money effects are saga steps with
a named compensation. No document, comment or test may claim one transaction
across services.

Route source of truth: `docs/api/openapi.yaml`.
Service/controller map: `docs/api/api-endpoints.md`.
Behavior: `docs/requirements.md`.
Class shape: `docs/design/class/*.puml`.

## Documents and philosophy

The documents are the specification, not background reading. Before a change,
read the ones that own the fact you are touching, and never leave two documents
disagreeing.

| Question                                                  | Document                                                         |
| --------------------------------------------------------- | ---------------------------------------------------------------- |
| What is the HTTP contract?                                | `docs/api/openapi.yaml`                                          |
| Which service owns a route, role or internal call?        | `docs/api/api-endpoints.md`                                      |
| What must the business rule be?                           | `docs/requirements.md`                                           |
| What does the subsystem look like?                        | `docs/architecture/diagrams-and-design.md`, `docs/design/*.puml` |
| Why was a pattern chosen, and what does it cost?          | `docs/design/class/design-patterns.md`                           |
| How is it built and deployed?                             | `docs/engineering-handbook.md`, `docs/deployment.md`             |
| What is the endpoint's transaction, events and retention? | `backend/apps/<service>/SPEC.md`                                 |

Rules that follow from that philosophy:

- One fact has one authoritative place. Other documents reference it; they do
  not restate it differently.
- A behavior change updates code, SPEC, OpenAPI and the affected design documents
  in the same change.
- A claim of atomicity stops at the service boundary. Never write "one commit"
  across two services; write the saga step and its compensation.
- Ownership is never duplicated: one schema, one writer. A second writable copy
  of a fact is a bug even if it is convenient.
- Prefer deleting a stale claim or table row over keeping it "for history"; git
  keeps the history.
- `prompts/` is an input archive. Read it if useful, never edit it.
- Before a multi-file move, snapshot the touched files and restore that snapshot
  if the run is interrupted. Never `git checkout -- .` with unrelated dirt.
- No commit, push, branch or `ISSUES.md` tick without the user's confirmation.
- Run the full gate before claiming done:
  `npm run format:check && npm run lint && npm run build && npm test -- --maxWorkers=2`.
  Format Markdown and validate PlantUML when documents changed.
- Do not ask the user to choose between facts you can check in the repository.
  Investigate first; ask only for a real product decision.

## Task source

GitHub issues are the backlog. One issue = one vertical slice = one PR.
The issue's acceptance criteria are the definition of done. Open the docs only
when the issue points at them. Do not implement endpoints no issue asks for.

## Architecture

- Seven deployables, one Postgres server, one schema per service
  (`s1_access` ... `s7_recon`), one Redis, one Kafka broker.
- Each service has its own package, lockfile, Prisma schema/migrations,
  Dockerfile, runtime image and migration image.
- Normal Nest feature modules:
  `src/<feature>/{controller,service,dto,entities,repositories,ports,adapters,workers}`
  plus `<feature>.module.ts`. `app.module.ts` imports features only.
- Repositories are the only Prisma users. Services depend on ports.
- Entities mirror Prisma models. No one-line placeholders, no
  `as unknown as Record` casts.
- Cross-service access goes through a port (HTTP or broker), never another
  service's tables.
- A money write is one local transaction in the owning schema: state, history,
  ledger, audit, outbox and idempotency completion. Cross-service steps are saga
  steps with a compensation; there is no distributed transaction.
- Idempotency rows and callback dedup rows live in the schema of the service that
  owns the endpoint, never in a shared table.
- Apps never run migrations. Migration jobs are serialized: Prisma takes a
  Postgres advisory lock and concurrent jobs fail with `P1002`. Migration names
  stay unique per service (for example `20261210000000_s2_primitives`) because
  all services share `public._prisma_migrations`.
- Each producing service owns an `outbox_event` table and publishes through it.
  Consumers deduplicate by the `eventId` header. Topics are keyed by aggregate id
  (wallet, payment). Do not add a producer or consumer unless the issue needs it.
- A route that moves between services has one owner lease (S1 `service_lease`)
  with a fencing token; both services never write it at once.

## Per-issue loop

1. Read the issue, then find the owning service and feature via `x-service` and
   `docs/api/api-endpoints.md`.
2. Read the endpoint section in `backend/apps/<service>/SPEC.md`; fill its
   `TBD` fields before writing tests: transaction boundary, events emitted and
   consumed, compensations, and retention.
3. Write the failing tests first, named `<SPEC id> - <behavior>`. Confirm they
   fail for the right reason.
4. Extend the repository port and its Prisma implementation, then the service.
   DTO and controller already exist.
5. Wire the feature module. Run that service's tests, lint and build.
6. Cross-service call: call the port, fake it in tests, add the real adapter
   only when the issue needs it.
7. Async work: write the outbox row in the same transaction. Consumers are
   idempotent by `eventId` in their own `processed_event` table.
8. Money path: use the isolation and lock rule from "Consistency and money",
   and wrap transient retries with `withTransactionRetry`. A saga step is
   idempotent by `(sagaId, step)` and names its compensation.
9. Migration: owning service's schema only, forward-only.
10. Multi-file move (route or table ownership): snapshot the touched files
    first, keep the gate green before the owner flip, restore the snapshot if
    the run is interrupted. Never `git checkout -- .` with unrelated dirty work.
11. Update the SPEC status to `implemented` with the test file path, and touch
    `ISSUES.md` in the same change.

## Tests

Real tests only. No placeholder assertions, no snapshot-only tests, no
accepting `501` as the final behavior of an implemented route.

- Unit: service with mocked ports; happy path, boundaries, every SPEC error.
- Repository integration: real Postgres from Compose, migrated schema,
  compare-and-set and immutability included.
- Contract: controller route and DTO against OpenAPI.
- One end-to-end smoke per critical flow (auth, payment, refund, webhook).
- Money paths: serialization retry, saga step + its compensation, duplicate
  callback, lease fencing and refund recovery are tested, not assumed.
- Archive/retention changes: a round-trip test proves rows leave the hot window,
  the manifest commits first, and a second worker does not archive twice.

A test that never failed is not evidence.

## Role integrity

Role assignment is data and only the database changes it. No service, admin UI
or script promotes or revokes a role outside a repository using a scoped
Postgres role. Privileged surfaces (the admin dashboard) wrap that scoped
connection. The role part of a record is immutable: append a new record with
who, when, why and the previous value; current state is a projection. Audit in
the same transaction.

A grant test must prove the app role cannot `UPDATE` or `DELETE` role columns.
Until that test exists, no endpoint writes roles. The service that does not own
the role stores a read-only projection and never a second writable copy.

## Communication

Where each kind of communication lives in the code:

| Path                    | Code                                                                                            | Rule                                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sync service-to-service | `<feature>/ports/*.port.ts` + HTTP adapter using `ResilientHttpClient` from `@paylink/platform` | Caller owns timeout, bounded retry and circuit breaker. Never read another service's tables.                                                       |
| Async events            | `MessageBrokerPort` + the producing service's outbox (`OutboxService`, `OutboxRelayWorker`)     | Publish only through the owning service's outbox, in the same transaction as the state change. Consumers dedupe by `eventId` in `processed_event`. |
| Read models / analytics | Event-fed projection in the reader's schema, or an internal read port                           | Never read another service's tables. Expose `asOf` and lag.                                                                                        |
| Shared state            | PostgreSQL through repositories                                                                 | Source of truth for money, audit and idempotency.                                                                                                  |
| Ephemeral state         | `RedisService` from `@paylink/platform`                                                         | Cache, locks and rate limits only. Never money, audit or idempotency. A Redis outage degrades; Postgres still has the truth.                       |

The broker decouples services: a producer knows only a topic, a consumer knows
only its group. A service can restart independently while messages wait in the
log. Kafka is the production adapter; tests use the in-memory broker.

## Consistency and money

| Concern             | Rule                                                                                                                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Money write         | One local transaction at `READ COMMITTED` with `FOR UPDATE` locks or compare-and-set; retry `40001`, `40P01`, `55P03` and Prisma `P2034` with `withTransactionRetry` from `@paylink/platform`.         |
| Duplicate request   | Claim `(actor_type, actor, endpoint, key)` by unique insert before work; complete in the same transaction as the effect. Same key with a different payload hash is `409`; no `CONFLICT` row is stored. |
| Payment/refund      | S3 commits payment, history, audit, outbox and idempotency together.                                                                                                                                   |
| Hold/settle/credit  | S2 commits ledger transaction, lines, balance projection and audit together.                                                                                                                           |
| Cross-service money | Saga step idempotent by `(sagaId, step)`; failure runs the named compensation. `UNKNOWN` keeps the hold.                                                                                               |
| Exact-once effect   | Unique constraints plus consumer `processed_event(eventId)`. Broker redelivery never doubles an effect.                                                                                                |

Money is never eventual. Notifications and analytics may be.

## Change safety

- Before a multi-file move (route or table ownership, doc rename), record a hash
  and a pre-edit copy of every file you will touch. Restore from that snapshot if
  the run is interrupted; restore only recorded files.
- Never `git checkout -- .` while unrelated work is dirty.
- Keep the gate green before an owner flip. Rollback is a config flip plus a
  restore, not a hand edit.
- One move at a time: lock the run, treat a dead pid or a lock older than 30
  minutes as stale.

## Data lifecycle

- Hot window is 90 days; audit is retained 7 years. `retention_until` is a
  compliance date, never a TTL.
- The owning service archives its own rows to compressed NDJSON; the manifest row
  commits before any delete and carries the checksum. Never archive another
  service's rows.
- Add a BRIN index on time columns now; range-partition a table when it passes
  roughly 10M rows. Postgres has no transparent row compression, so do not claim
  it in docs or comments.
- The manifest and the archive object are the evidence; a test must read back
  before the source rows are gone.

## Scale and operations

- Dev Compose is a single broker with single-partition topics. Production needs
  keyed topics, more partitions, replication factor 3 and DLQ topics. Record the
  values per environment in `docs/deployment.md`.
- One Postgres server: PgBouncer plus a per-service connection limit and scoped
  database users.
- S7 analytics reads projections or a read replica, never the primary money
  tables.
- A scale claim in a diagram needs the wiring in code or an explicit "design
  only" label.

## Done

- Acceptance criteria met and tests passing.
- No `NotImplementedException` left on the routes the issue covers.
- `format:check`, `lint`, `build`, service tests green.
- SPEC, OpenAPI and docs updated when behavior changed.

## Marking progress

`ISSUES.md` is the progress checklist (`[ ]` open, `[x]` done).

Tick `[x]` only when the issue's checks pass in full and the change is part of an
accepted commit. Then set the SPEC row to `implemented` with the test file path
and update the affected documents in the same change.

Never tick on partial checks or on a passing build alone. Untouched routes keep
returning `501`.

## Guardrails

- Never edit another service's schema or migrations.
- Never write another service's tables or claim a distributed transaction.
- Apps never migrate at start.
- No secrets in tracked files.
- No fake success or fake auth.
- Do not bypass DTO validation.
- Untouched routes keep returning `501` problem+json.
- External systems stay external in the diagrams.
- Never archive or delete a row before its manifest row commits; never archive
  another service's rows.
- No second writable role source.

## Commands

```bash
# backend checks
npm run format:check && npm run lint && npm run build
npm test -- --maxWorkers=2
# on NixOS run the backend commands inside `devenv shell` so Prisma resolves
# the Nix-provided query engine

# one service
npm --prefix backend/apps/<service> run build
(cd backend && npm test -- --testPathPattern apps/<service>)

# one suite
cd backend && npm test -- --testPathPattern <name>

# version pins
node scripts/check-versions.mjs

# local services (Postgres, Redis, Kafka)
devenv up
kafka topics        # create the topic contract; kafka status, kafka reset

# stack
cd docker && ../scripts/docker/up.sh
curl -fsS http://localhost:3000/api/v1/health/ready
```

## Where to look

- `backend/apps/<service>/SPEC.md` - endpoint contract, including transaction
  boundary, events, compensations and retention.
- `docs/engineering-handbook.md` - policy (§3 Postgres, §5 async).
- `docs/architecture/diagrams-and-design.md` - subsystem ownership and the
  consistency model.
- `docs/deployment.md` - runtime facts, dev vs production values.
- `docs/design/` - diagrams.
- `ISSUES.md` - progress; every SPEC id is referenced exactly once.
