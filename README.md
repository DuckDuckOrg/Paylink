# PayLink

NestJS microservices for the PayLink payment platform. Seven services (S1–S7)
are independently deployable: each has its own package, lockfile, Prisma schema,
migrations and Dockerfile. Locally, one Docker Compose stack runs all seven plus
PostgreSQL, Redis and Kafka. The 46 documented operations are implemented behind
the S1 gateway.

## Quick start (two commands)

```bash
docker compose -f docker/docker-compose.yml up -d --build
curl -fsS http://localhost:3000/api/v1/health/ready
```

The Compose stack runs the migrate jobs before the services. For the Nix
development loop (Postgres, Redis, Kafka, Node and Prisma engines), use
`devenv up` and `devenv shell` as described below; mock billers run with
`node simulators/billers.mjs`.

Read [`docs/engineering-handbook.md`](docs/engineering-handbook.md) before
changing code, and [`docs/deployment.md`](docs/deployment.md) to run the stack.

## Services

| Service                      | Directory                               | Schema            | Public        |
| ---------------------------- | --------------------------------------- | ----------------- | ------------- |
| S1 Access & Security Gateway | `backend/apps/s1-access-security`       | `s1_access`       | yes (`:3000`) |
| S2 Account & Ledger          | `backend/apps/s2-account-ledger`        | `s2_account`      | no            |
| S3 Payment Orchestration     | `backend/apps/s3-payment-orchestration` | `s3_payment`      | no            |
| S4 Fraud & Risk              | `backend/apps/s4-fraud-risk`            | `s4_fraud`        | no            |
| S5 Biller Integration        | `backend/apps/s5-biller-integration`    | `s5_biller`       | no            |
| S6 Notification              | `backend/apps/s6-notification`          | `s6_notification` | no            |
| S7 Reconciliation            | `backend/apps/s7-reconciliation`        | `s7_recon`        | no            |

All routes live under `/api/v1`. Health:

- `GET /api/v1/health` — liveness.
- `GET /api/v1/health/ready` — Postgres and Redis.
- `GET /api/v1/health/services` — S1 only, aggregated view of all seven.

The API contract is [`docs/api/api-endpoints.md`](docs/api/api-endpoints.md) and
[`docs/api/openapi.yaml`](docs/api/openapi.yaml) (46 operations, each tagged with
its service).

## Repository layout

```text
backend/
  apps/s1-access-security ... s7-reconciliation
      src/              # api, application, entity, repository, port, worker, adapter
      prisma/           # per-service schema and migrations
      Dockerfile        # runtime, migrate and development targets
      package.json      # service dependencies and its own lockfile
  platform/             # thin shared infrastructure package (@paylink/platform)
  test/                 # unit, contract and module-boot tests
docker/                 # Compose stack (seven images + infrastructure)
scripts/                # build, security, verification, local Kafka helper
devenv.nix              # Nix dev environment (Node, Postgres, Redis, Kafka, Prisma engines)
docs/                   # requirements, architecture, API, deployment
```

Each service owns its controllers, DTOs, entities, repositories and application
services. Database access goes through a repository; only repositories import the
generated Prisma client. The shared platform package holds bootstrap, config,
health, cache and problem-detail helpers, and has no database client of its own.

## Local setup with Nix

Open the dev shell first (it pins Node 24, Postgres, Redis, Kafka and the
Prisma engines):

```bash
direnv allow                 # loads the shell automatically in this directory
# or, without direnv:
devenv shell
```

Inside the shell:

```bash
devenv up                    # local Postgres, Redis and Kafka
cd backend/platform && npm ci && npm run build
for app in apps/*; do (cd "$app" && npm ci) || exit 1; done
cp .env.example .env
for app in apps/*; do (cd "$app" && npx prisma generate) || exit 1; done
```

Run a service from its own package directory so its `.env` and Prisma client
apply:

```bash
cd apps/s1-access-security
npx prisma migrate dev       # apply this service's migrations only
npm run start:dev
```

Every service connects to the same database, but its Prisma schema binds every
model to that service's own schema (`s1_access`, `s2_account`, and so on).
Compose passes one database URL; isolation comes from the per-service Prisma
schema, not from the URL.

`devenv.nix` also pins the Prisma 6 engines and exports their paths, so Prisma
works in `devenv shell` without extra environment setup.

Kafka runs as a single-node KRaft broker on `127.0.0.1:9092`. `devenv up`
starts it with Postgres and Redis; declare the topic contract once:

```bash
kafka topics      # create paylink.payments, ...-results, biller-events, notifications, audit
kafka status      # process status and broker readiness
kafka list        # existing topics
kafka logs        # broker logs
kafka reset       # stop broker and delete $DEVENV_STATE/kafka
```

`kafka up`, `kafka down` and `kafka restart` control only the broker. The same
commands are available as `scripts/kafka.sh` outside the shell.

Compose also publishes Kafka on `127.0.0.1:9092`. Run one broker at a time:
stop `paylink-kafka-1` before `devenv up`, or they fight for the port. The
Compose broker advertises `kafka:9092` on its internal network, so host Kafka
clients should use the devenv broker.

App installs use npm's `install-links`, so `@paylink/platform` is copied into
each app's `node_modules` (as in the production image) instead of symlinked.
After changing platform code, rebuild it and re-run `npm install` in the app.

## Local setup without Nix

Fastest loop for one service: infrastructure in Docker, app on the host.

1. Node 24 (see `.node-version`), then start only the infrastructure:

   ```bash
   cd docker
   cp .env.example .env
   docker compose -f docker-compose.yml up -d postgres redis kafka
   ```

   No Docker at all? Install Postgres 16 and Redis locally. Kafka is needed
   only for the async paths (S6 outbox relay and payment-result consumer).

2. Install dependencies:

   ```bash
   cd backend/platform && npm ci && npm run build
   cd ../apps/<service> && npm ci
   ```

3. Configure `backend/.env` (`cp backend/.env.example backend/.env`):

   ```dotenv
   DATABASE_URL=postgresql://paylink:paylink@127.0.0.1:5432/paylink
   REDIS_URL=redis://127.0.0.1:6379
   KAFKA_BROKERS=127.0.0.1:9092
   BETTER_AUTH_SECRET=<32+ chars>
   ```

4. Migrate once per schema change, one service at a time (Prisma takes an
   advisory lock):

   ```bash
   cd backend/apps/<service>
   npm run prisma:generate
   npx prisma migrate dev
   ```

5. Run with hot reload:

   ```bash
   npm run start:dev
   ```

For a single service this avoids building the Compose images entirely. Use
`../scripts/docker/up.sh` only when you need the full stack or
production-like images.

## Docker Compose

```bash
cd docker
cp .env.example .env        # replace every placeholder secret
../scripts/docker/up.sh     # preflight ports, start infra, then the stack
curl -fsS http://localhost:3000/api/v1/health/ready
../scripts/docker/prune.sh  # optional: reclaim build cache and dangling images
docker compose down -v      # stop and delete data
```

`up.sh` fails in under a second if a host port is already taken, starts
Postgres/Redis/Kafka first, then the rest. It builds runtime images for changed
services only (`CHANGED=1`) and reuses the BuildKit cache; use `DEV=1` for the
hot-reload development target:

```bash
DEV=1 ../scripts/docker/up.sh   # tsc watch + bind-mounted source
```

Migrations run one service at a time (concurrent Prisma migrations deadlock on
the advisory lock), and the services do not wait for Kafka to boot. Host ports
bind to `127.0.0.1` only. To build and start manually instead:

```bash
cd docker
../scripts/docker/build.sh
docker compose -f docker-compose.yml up -d --no-build
```

The stack contains `postgres`, `redis`, a single-node KRaft `kafka` broker, a
one-shot `kafka-init` topic job, one migration job per service and the seven
services. Each service builds from its own
`backend/apps/<service>/Dockerfile`; no shared runtime image exists. Apps start
only after their own migrations finish. Portainer is optional:
`docker compose --profile tools up -d portainer` exposes it at
<http://localhost:9000>.

### Migrated vs non-migrated stack

Each service owns a Postgres schema (`s1_access` … `s7_recon`) created by its
migration job. The difference is visible when you skip or lose migrations:

| State                                                              | What happens                                                                                                                                                                       |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrated                                                           | `migrate-*` jobs exit 0 (applying or "No pending migrations"), schemas exist, repository queries work, `/api/v1/health/ready` is ok.                                               |
| Not migrated (fresh volume or app started without its migrate job) | The app still boots and `/api/v1/health` (liveness) is ok, but queries against missing tables fail with Prisma `P2021` ("table does not exist") and business endpoints return 500. |
| Partially migrated                                                 | Only the service whose schema is missing fails; the other services keep working.                                                                                                   |

Check and repair:

```bash
cd docker
docker compose -f docker-compose.yml run --rm migrate-s3-payment-orchestration prisma migrate status
docker compose -f docker-compose.yml exec postgres psql -U paylink -c '\dn'
docker compose -f docker-compose.yml up -d          # reruns the migrate jobs
docker compose -f docker-compose.yml down -v        # wipe and re-migrate from scratch
```

Apps never run migrations themselves; the migration images contain only the
Prisma CLI and the service schema.

Scale a service (only S1 publishes a host port, so replicas do not collide):

```bash
docker compose -f docker-compose.yml up -d --scale s3-payment-orchestration=3
```

Run Compose from inside `devenv shell`: the dev shell includes the Docker CLI and
Compose plugin, so the same commands work there.

## Building and deploying one service

Each service has its own runtime image and migration image:

```bash
cd backend
docker build -f apps/s3-payment-orchestration/Dockerfile --target runtime \
  -t registry.example/paylink/s3-payment-orchestration:1.0 .
docker build -f apps/s3-payment-orchestration/Dockerfile --target migrate \
  -t registry.example/paylink/s3-payment-orchestration-migrate:1.0 .
```

Run it against your infrastructure:

```bash
docker run --rm -p 3000:3000 \
  -e NODE_ENV=production \
  -e SERVICE_NAME=s3-payment-orchestration \
  -e DATABASE_URL='postgresql://paylink:paylink@host:5432/paylink' \
  -e REDIS_URL='redis://host:6379' \
  -e KAFKA_BROKERS='host:9092' \
  -e BETTER_AUTH_SECRET="$BETTER_AUTH_SECRET" \
  registry.example/paylink/s3-payment-orchestration:1.0
```

`./scripts/docker/build.sh` builds all fourteen images (seven runtime, seven
migration) in parallel through `docker/bake.hcl`. `PUSH=1` pushes them.
`SERVICE=s3-payment-orchestration` builds only that service's two images,
`CHANGED=1` builds only services touched in the worktree (platform or shared
config changes rebuild all), and `CACHE_DIR=/path/to/cache` persists BuildKit
cache between runs. The equivalent manual command is
`cd docker && docker buildx bake -f bake.hcl`.

## Testing and CI

From `backend/`:

```bash
npm run format:check
npm run lint
npm run build
npm test
```

`npm test` skips the integration specs unless `INTEGRATION_DATABASE_URL` is
set. To run the repository round-trips, migrate all seven services first (they
share `public._prisma_migrations`) and then pass the URL explicitly:

```bash
npm run prisma:migrate:deploy
INTEGRATION_DATABASE_URL="$DATABASE_URL" npm run test:integration
```

The script exits non-zero when `INTEGRATION_DATABASE_URL` is missing, so a
"pass" cannot mean "all skipped".

From the repository root:

```bash
./scripts/check-versions.mjs     # Node and Prisma pins agree in every service
./scripts/security/osv-scan.sh   # lockfile vulnerability scan (Docker)
./scripts/verification/verify.sh # versions, format, lint, build, tests, diagrams,
                                 # and a full compose + standalone image smoke test
```

`verify.sh` keeps its own Compose project (`paylink-verify`) on alternate ports,
so it does not touch a stack you already have running. Set `VERIFY_STACK=0` to
skip the container smoke test.

CI runs on every push and pull request, plus a nightly full run. A `changes` job
detects touched areas: only changed services are built, lint/test still run once,
dependency audits run only when lockfiles change, and the Docker stack smoke test
runs on PRs as a config check with the full boot on `main` and the nightly run.
`node_modules` are cached across jobs, and Docker layers use the GitHub Actions
cache. The `ci` job is the single required status check; docs-only changes skip
the application jobs.

## Documentation

- [`docs/requirements.md`](docs/requirements.md) — requirements.
- [`docs/architecture/diagrams-and-design.md`](docs/architecture/diagrams-and-design.md) — architecture.
- [`docs/api/api-endpoints.md`](docs/api/api-endpoints.md) — 46 endpoints and their services.
- [`docs/deployment.md`](docs/deployment.md) — service matrix, schemas, ports, Kafka.
- [`docs/engineering-handbook.md`](docs/engineering-handbook.md) — policy and conventions.
- [`docs/design/`](docs/design) — PlantUML diagrams.
