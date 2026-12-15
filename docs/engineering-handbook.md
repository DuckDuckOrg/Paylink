# PayLink engineering handbook

## Postgres + Redis in this repo

| Store             | What lives here                                                                                                     | May be lost? | Must be durable?                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- | ------------ | --------------------------------------------- |
| `s1_access`       | Better Auth identities, sessions, accounts, verification, 2FA, RBAC                                                 | No           | Yes                                           |
| `s2_account`      | Customer/agent accounts, ledger, balances, audit records, health probes                                             | No           | Yes                                           |
| `s3_payment`      | Quotes, payments, state history, retries, idempotency, fees, promotions, commissions, refunds, sagas, outbox, audit | No           | Yes                                           |
| `s4_fraud`        | Limit rules and daily allowances                                                                                    | No           | Yes                                           |
| `s5_biller`       | Billers, services, input fields, biller calls and events, batch files and items                                     | No           | Yes                                           |
| `s6_notification` | Outbox events, notification tasks, deliveries                                                                       | No           | Yes                                           |
| `s7_recon`        | Settlement records, reconciliation runs, discrepancies, event-fed projection, processed events                      | No           | Yes                                           |
| Redis             | Cache, rate-limit counters, session/token cache, distributed locks                                                  | Yes, always  | Never for money, balances, audit, idempotency |

Redis is never the source of truth. The outbox row in Postgres is the delivery
guarantee; Redis only moves the work.

## 1. Philosophy

- Delegate to a first-party Nest package (`@nestjs/outbox`, `@nestjs/webhooks`)
  before writing infrastructure yourself.
- Take the smallest complete change: delete before adding, extend before
  rewriting.
- A "service" means one of S1–S7, not a process. One repo, seven deployables.
- Prefer boring, supported versions. No peer-dependency hacks in application
  code; the single accepted exception is documented in `backend/.npmrc`.
- Docs, OpenAPI and diagrams change in the same PR as the code.

## 2. Service ownership

- One owner per subsystem: controllers and API, schema, jobs, docs.
- Cross-service access goes through a port interface or HTTP. No service reads
  or writes another service's business tables.
- Documented exceptions: audit rows are written by the service that owns the
  money or admin action, in its own schema. S2 Audit Trail aggregates them
  through a read port; it does not write them.
- Outbox rows live in the producing service's schema and are relayed by that
  service. S6 consumes events and owns notifications; it is not a shared outbox.
- Idempotency and callback-dedup rows live in the schema of the service that owns
  the endpoint.
- A route that moves between services uses the S1 `service_lease` with a fencing
  token, so only one service writes it at a time.
- Adding a table to another service's schema requires that owner's review.

## 3. PostgreSQL rules

- One database, one schema per service: `s1_access` … `s7_recon`. `public` holds
  only `_prisma_migrations`.
- Each service owns `apps/<service>/prisma/schema.prisma` and its migrations.
  It connects with `DATABASE_URL` to the shared database; its Prisma schema
  binds every model to `sN`. Migrations run as a separate
  one-shot job for that service only, never at application start.
  Migration jobs never run concurrently: Prisma takes a Postgres advisory lock
  and concurrent jobs fail with `P1002`. Compose serializes them.
- Database access goes through a repository in the owning Nest feature module
  (`src/<feature>/repositories`). Only those repositories import the generated
  Prisma client; controllers and application services depend on the repository
  port.
- An entity in `src/<feature>/entities` is a Prisma type re-export
  (`export type { Model } from '@prisma/client'`), never a one-line placeholder.
  A repository port returns a domain or Prisma model type — never `unknown` —
  and does not cast through `Record`. `backend/test/unit/repository-hygiene.spec.ts`
  enforces both rules, and `npm run test:integration` proves one real round-trip
  per service against a migrated schema.
- Money is stored as `numeric`/decimal and carried through JSON as strings.
  Never a float, never a JSON number.
- A financial write is one local transaction in the owning schema: state change,
  history, ledger, audit, outbox and idempotency completion commit together or
  not at all. There is no transaction across services; a process cannot commit
  another process's schema.
- Cross-service money steps are sagas. Each step is idempotent by
  `(saga_id, step)` and names its compensation; failure runs the inverse step,
  never a delete. `UNKNOWN` keeps the hold until reconciliation.
- Transactions run at `READ COMMITTED` with explicit `FOR UPDATE` row locks or
  compare-and-set. Serialization failures (`40001`), deadlocks (`40P01`), lock
  timeouts (`55P03`) and Prisma `P2034` are retried with `withTransactionRetry`
  from `@paylink/platform`. Business errors are never retried.
- A duplicate request is rejected by a unique claim on
  `(actor_type, actor_id, endpoint, idempotency_key)` in the owning schema before
  work starts; the stored response replays. Same key with a different payload
  hash is a conflict.
- Consumers deduplicate by `event_id` in their own `processed_event` table.
  Broker redelivery never doubles a financial effect.
- Migrations are forward-only, reviewed, tested on a fresh database and on the
  previous revision. No destructive `ALTER` without a backfill plan.
- No cross-schema foreign keys today. If one is ever needed, the owning service
  must accept the coupling; otherwise store the id and resolve it through a port.

## 4. Redis rules

- Redis is cache, rate-limit state, session cache and locks. It is never a
  message queue: delivery comes from each producer's outbox and Kafka. Redis is
  never the source of truth for money, balances, audit or idempotency.
- Keys are namespaced `paylink:<service>:<entity>:<id>`. No cross-service key
  writes.
- Every key has a TTL unless it is a rebuildable cache, and the code says why.
- A Redis outage degrades: readiness reports the cache as degraded, the request
  path falls back to the database, and only security-critical paths fail closed.
- The outbox provides the delivery guarantee. A lost Redis message is replayed
  from Postgres; a duplicate is dropped by the inbox.

## 5. Async work and webhooks

- Every cross-service event goes through the producing service's transactional
  outbox, written in the same local transaction as the state change. Never
  publish inside a request before that transaction commits.
- Delivery is at-least-once; each consumer records `processed_event(event_id)`
  with its effect and ignores a redelivery.
- A webhook is acknowledged only after the receiver commits its own intake row
  and outbox row. A `200` means the event was durably accepted, not that the
  payment finished.
- The financial effect happens in the consuming service's own transaction, never
  in the webhook receiver's transaction.
- A callback is deduplicated by `(biller_id, event_id)` in the receiver's schema.
  A duplicate never creates a second intake row or a second financial effect; an
  unsigned or replayed call is rejected before persistence.

## 6. Authentication and authorization

- Better Auth owns identities and sessions in S1. Application tables reference
  the user by `authUserId`.
- RBAC is default-deny. Sensitive actions require step-up.
- Internal services are not public. Stubs do not fake authentication.

## 7. API rules

- All routes live under `/api/v1`. Requests are validated by DTOs, errors are
  RFC 7807 `application/problem+json`, and internals never leak.
- Health lives under `/api/v1/health`; readiness details never expose secrets.
- Contract tests keep the controllers and `docs/api/openapi.yaml` in sync. A new
  endpoint without an OpenAPI entry fails CI.

## 8. Deployment rules

- Docker Compose is the only orchestration. `docker/docker-compose.yml` runs the
  seven services plus Postgres, Redis and Kafka on one host; there is
  no Swarm or stack file.
- One Dockerfile per service under `backend/apps/<service>`. Each service builds
  its own runtime image and its own migration image. There is no shared image
  that selects a service by command.
- Apps never run migrations; deploy is migration-first, one job per service,
  serialized.
- Only S1 publishes a host port by default, bound to `127.0.0.1`. Portainer is
  behind the `tools` Compose profile. S2–S7 are reachable on the internal
  network.
- Local builds use `scripts/docker/build.sh` (Bake, parallel, shareable cache);
  CI caches `node_modules` and Docker layers keyed by lockfiles.
- Secrets come from the environment or a secret store, never from the image.
- Local development uses `devenv up` for Postgres, Redis and Kafka;
  `kafka topics` declares the topic contract. Compose stays the deployment path.

## 9. Testing and definition of done

- Unit test for logic, contract test for routes, compose smoke test for wiring.
- `npm run format:check`, `npm run lint`, `npm run build`, `npm test` and
  `./scripts/verification/verify.sh` pass.
- Docs, OpenAPI and diagrams are updated in the same change.
- Never commit `.env`, `node_modules`, `dist`, `.devenv` or `.direnv`.

## 10. Dependencies and images

- Delegate to a first-party Nest package before writing infrastructure. Current
  delegation: `@nestjs/outbox` (outbox, relay, retries, dead letters, inbox),
  `@nestjs/webhooks` (signed intake), `@thallesp/nestjs-better-auth` (session
  guard and decorators in S1), `@arcjet/nest` (bot and abuse shield in S1; the
  gateway's own throttle is the rate limiter).
- Every dependency must support Nest 12 and Node 24. If its peer range does not,
  do not adopt it and do not weaken npm for it. The single documented exception
  is `@arcjet/nest` in S1 (see Accepted risks in §11).
- Each service Dockerfile has targets: `build`, `production-deps`, `runtime`,
  `migrate`, `development`. Runtime has no Prisma CLI, no schema and no source.
  Apps never run migrations.
- The shared `backend/platform` package is built into every service image. It
  holds bootstrap, config, health, cache and problem details; each service owns
  its Prisma client. Do not put a database client or business code in platform.
- Version pins live in one place each: `.node-version`, each
  `backend/apps/<service>/package.json`, each service Dockerfile, and
  `devenv.nix`. `scripts/check-versions.mjs` fails on drift.
- Gates on every pull request: `check-versions.mjs`,
  `npm audit --omit=dev --audit-level=high` per package, `osv-scanner` on the
  lockfiles.
- Security-only transitive overrides live in `backend/package.json`
  (`overrides`). They are bumped in the same PR as the advisory that forced them
  and must keep `npx prisma validate` and the test suite green.
- Weekly grouped dependency PRs are configured in `.github/dependabot.yml`.
  Majors are reviewed manually; patches may auto-merge after CI.

## 11. Accepted risks

| Risk                                                                              | Why it is accepted                                                                                                                     | Expiry / trigger                                                                  |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `@arcjet/nest@1.17.0` declares `@nestjs/common ^10 \|\| ^11` while we run Nest 12 | The guard is isolated to S1 and pinned exactly; the install uses `legacy-peer-deps` (see `backend/.npmrc`). No other package needs it. | Revisit when Arcjet widens the peer range or Nest publishes a compatible release. |
| Patch drift between Nixpkgs Node and the Docker `node` tag                        | Both track Node 24; `check-versions.mjs` asserts the major version only.                                                               | Revisit if a minor-version bug affects one of them.                               |
| One PostgreSQL server for seven services                                          | Isolation is by schema, and no service reads another's business tables. Cheaper than seven servers at this stage.                      | Split a service to its own database when its load or compliance needs it.         |
| `glob@7.2.3` via jest 29 (dev-only)                                                | Only the test runner uses it; no production path does. Ignored in `.osv-scanner.toml` with a reason and an expiry.                      | Revisit when jest ships `glob >= 14`, or on 2027-06-01 when the ignore expires.    |
