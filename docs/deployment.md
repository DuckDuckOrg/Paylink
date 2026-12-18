# Deployment

One repository, seven independently deployable services. Each service has its own
package, lockfile, Prisma schema, migrations and Dockerfile. Locally they run as
one Compose stack; in production each runtime image runs on any container
platform. Docker Compose is the only orchestration in this repository.

## Services

| Service                      | App directory                           | Package                             | Database schema   | Host port |
| ---------------------------- | --------------------------------------- | ----------------------------------- | ----------------- | --------- |
| S1 Access & Security Gateway | `backend/apps/s1-access-security`       | `@paylink/s1-access-security`       | `s1_access`       | `3000`    |
| S2 Account & Ledger          | `backend/apps/s2-account-ledger`        | `@paylink/s2-account-ledger`        | `s2_account`      | internal  |
| S3 Payment Orchestration     | `backend/apps/s3-payment-orchestration` | `@paylink/s3-payment-orchestration` | `s3_payment`      | internal  |
| S4 Fraud & Risk              | `backend/apps/s4-fraud-risk`            | `@paylink/s4-fraud-risk`            | `s4_fraud`        | internal  |
| S5 Biller Integration        | `backend/apps/s5-biller-integration`    | `@paylink/s5-biller-integration`    | `s5_biller`       | internal  |
| S6 Notification              | `backend/apps/s6-notification`          | `@paylink/s6-notification`          | `s6_notification` | internal  |
| S7 Reconciliation            | `backend/apps/s7-reconciliation`        | `@paylink/s7-reconciliation`        | `s7_recon`        | internal  |

All services expose the same health contract under `/api/v1`:

| Route                         | Purpose                                                                                                                                                                                                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/health`          | Liveness. No dependencies touched.                                                                                                                                                                                                                                                             |
| `GET /api/v1/health/ready`    | Readiness. `503` when Postgres is down; a Redis outage returns `200` with the cache reported as degraded. S1 auth endpoints then fail closed with `503` because the rate limiter is unavailable. Kafka is not a readiness dependency: the durable outbox keeps events while the relay retries. |
| `GET /api/v1/health/services` | S1 only. Aggregated view of all seven services.                                                                                                                                                                                                                                                |

S1 is the only public entry point. S2–S7 have no published host port; callers
inside the network use `http://s2-account-ledger:3000` …
`http://s7-reconciliation:3000`.

## Environment

| Variable                                              | Required          | Meaning                                                                                                                                    |
| ----------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                                        | yes               | `postgresql://user:pass@host:5432/db`; each service's Prisma schema binds its models to its own schema                                     |
| `REDIS_URL`                                           | yes in production | `redis://redis:6379`                                                                                                                       |
| `KAFKA_BROKERS`                                       | yes               | Comma-separated brokers; default `localhost:9092`.                                                                                         |
| `KAFKA_CLIENT_ID`                                     | no                | Defaults to the service name.                                                                                                              |
| `KAFKA_TOPIC_*`                                       | no                | Topic contract defaults live in platform config.                                                                                           |
| `SERVICE_NAME`                                        | recommended       | `s1-access-security` … `s7-reconciliation`                                                                                                 |
| `PORT`                                                | no                | Defaults to `3000`.                                                                                                                        |
| `NODE_ENV`                                            | yes               | `production` in images.                                                                                                                    |
| `BETTER_AUTH_SECRET`                                  | yes               | At least 32 characters.                                                                                                                    |
| `BETTER_AUTH_URL`                                     | yes for S1        | Public base URL of S1.                                                                                                                     |
| `ARCJET_KEY`                                          | no                | When empty, Arcjet is not loaded.                                                                                                          |
| `ARCJET_MODE`                                         | no                | `DRY_RUN` (default) or `LIVE`.                                                                                                             |
| `S1_URL` … `S7_URL`                                   | S1 only           | Service addresses used by the health board and gateway. S1 refuses localhost defaults when `NODE_ENV=production`.                          |
| `EVENTS_CONSUMER_ENABLED`, `OUTBOX_RELAY_ENABLED`     | no                | `true` by default. Set `false` for module-wiring tests or one-off jobs so no background loop hits the broker or database.                  |
| `OUTBOX_POLL_INTERVAL_MS`                             | no                | Relay tick, default `1000`, minimum `100`.                                                                                                 |
| `OUTBOX_BATCH_SIZE`                                   | no                | Events claimed per tick, default `50`, range `1..500`.                                                                                     |
| `OUTBOX_MAX_ATTEMPTS`                                 | no                | Publish attempts before terminal `FAILED`, default `5`, range `1..100`.                                                                    |
| `OUTBOX_LEASE_MS`                                     | no                | Claim lease before stale recovery, default `30000`, minimum `1000`.                                                                        |
| `UNKNOWN_RESOLVER_ENABLED`, `REFUND_RECOVERY_ENABLED` | S3 only           | Worker timers. `true` outside tests, `false` when `NODE_ENV=test`, so module-wiring tests start no loop.                                   |
| `UNKNOWN_RESOLVER_INTERVAL_MS`                        | S3 only           | Re-query tick, default `60000`.                                                                                                            |
| `REFUND_RECOVERY_INTERVAL_MS`                         | S3 only           | Refund recovery tick, default `300000`.                                                                                                    |
| `INTERNAL_SERVICE_TOKEN`                              | S1, S2, S3 and S4 | Shared secret for `POST /api/v1/internal/auth/step-up/verify`; S1 verifies it and rejects requests when absent or wrong, S2/S3/S4 call it. |

Copy `docker/.env.example` to `docker/.env` and change every secret. Never bake
secrets into an image. When a service runs outside Compose, load `.env` files in
this order, first match wins: `.env.<NODE_ENV>.local`, `.env.local`,
`.env.<NODE_ENV>`, `.env`, then `backend/.env`. A service started from
`backend/apps/<service>` therefore picks up both its own and the backend file.
Portainer is optional and off by default: `docker compose --profile tools up -d portainer`.

### S2 database roles

The S2 role migration creates `paylink_s2_app` and `paylink_s2_role_writer`
(both `NOLOGIN`). A deployed S2 connection must be a login role that is a member
of `paylink_s2_app`; it must not own S2 tables and must not be a member of
`paylink_s2_role_writer`. The migration job needs `CREATEROLE` (or superuser) the
first time the roles are created. Compose keeps the shared `paylink` superuser
URL for local work, so the grant boundary is only enforced when deployment uses
the scoped login.

## Build and run one service

Each service Dockerfile has the targets `build`, `production-deps`, `runtime`,
`migrate` and `development`. Compose runs `migrate` once per service before the
`runtime` image starts. The build context is `backend/` so the service can
compile its local `@paylink/platform` dependency.

```bash
# from backend/
docker build -f apps/s3-payment-orchestration/Dockerfile --target runtime \
  -t registry.example/paylink/s3-payment-orchestration:1.0 .
docker build -f apps/s3-payment-orchestration/Dockerfile --target migrate \
  -t registry.example/paylink/s3-payment-orchestration-migrate:1.0 .

docker run --rm -p 3000:3000 \
  -e NODE_ENV=production \
  -e SERVICE_NAME=s3-payment-orchestration \
  -e DATABASE_URL='postgresql://paylink:paylink@host:5432/paylink' \
  -e REDIS_URL='redis://host:6379' \
  -e KAFKA_BROKERS='host:9092' \
  -e BETTER_AUTH_SECRET="$BETTER_AUTH_SECRET" \
  registry.example/paylink/s3-payment-orchestration:1.0
```

The runtime image contains only that service's compiled code, its production
dependencies and the shared compiled platform package. It does not contain the
Prisma CLI, schemas or source.

Using the helper script (parallel Bake build via `docker/bake.hcl`):

```bash
./scripts/docker/build.sh                     # all 14 images, tag `local`
PAYLINK_TAG=1.0 ./scripts/docker/build.sh     # all 14 images, tag `1.0`
PUSH=1 PAYLINK_TAG=1.0 ./scripts/docker/build.sh

# Single service:
SERVICE=s3-payment-orchestration ./scripts/docker/build.sh

# Only services touched in the worktree (platform/shared changes rebuild all):
CHANGED=1 ./scripts/docker/build.sh

# Persistent BuildKit cache:
CACHE_DIR=/tmp/paylink-buildx ./scripts/docker/build.sh
```

Local stack start uses `scripts/docker/up.sh`: it fails fast when a host port is
busy, starts Postgres/Redis/Kafka first, then the rest. Host ports bind to
`127.0.0.1` only. `scripts/docker/prune.sh` reclaims BuildKit cache and dangling
images when disk grows.

## Migrations

Migrations run out-of-band, before the application, and never from an app
command. Each service migration image applies only that service's migrations.
Compose runs them **serialized** (`migrate-sN` waits for `migrate-sN-1`):
concurrent Prisma migrations deadlock on the Postgres advisory lock and fail
with `P1002`.

```bash
docker build -f apps/s3-payment-orchestration/Dockerfile --target migrate \
  -t paylink/s3-payment-orchestration-migrate:local .
docker run --rm \
  -e DATABASE_URL='postgresql://paylink:paylink@host:5432/paylink' \
  paylink/s3-payment-orchestration-migrate:local
```

Prisma keeps `_prisma_migrations` in `public`; the migration creates and owns the
service schema (`s3_payment` for S3). Do not point two services at the same
schema. The migration image contains only the Prisma CLI and that service's
schema and migrations, not the application build tree.

### Concurrent index creation in production

A plain `CREATE INDEX` blocks writes for the whole build. `CREATE INDEX
CONCURRENTLY` does not, but it cannot run inside a transaction block, and a
failed build leaves an `INVALID` index behind. Use this runbook when an index is
added to a large table, for example `s6_notification.notification_task` after 90
days of traffic.

Check the table and whether the index already exists:

```sql
SELECT reltuples::bigint AS estimated_rows,
       pg_size_pretty(pg_total_relation_size('s6_notification.notification_task')) AS size
FROM pg_class WHERE oid = 's6_notification.notification_task'::regclass;

SELECT indexname, indexdef FROM pg_indexes
WHERE schemaname = 's6_notification'
  AND tablename = 'notification_task'
  AND indexname = 'notification_task_owner_id_created_at_notification_id_idx';
```

For a migration that production has **not** applied yet:

1. Apply the fast column changes yourself, exactly as the migration does. No
   backfill is needed for `owner_id`/`created_at`.

   ```sql
   BEGIN;
   ALTER TABLE "s6_notification"."notification_task"
     ADD COLUMN "owner_id" UUID,
     ADD COLUMN "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
   COMMIT;
   ```

2. Build the index concurrently, outside a transaction, with the exact name
   Prisma expects.

   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
   CREATE INDEX CONCURRENTLY IF NOT EXISTS "notification_task_owner_id_created_at_notification_id_idx"
     ON "s6_notification"."notification_task"("owner_id", "created_at", "notification_id");
   SQL
   ```

3. Verify that it is valid and ready. Both columns must be `t`.

   ```sql
   SELECT i.indisvalid, i.indisready
   FROM pg_index i
   JOIN pg_class c ON c.oid = i.indexrelid
   WHERE c.relname = 'notification_task_owner_id_created_at_notification_id_idx';
   ```

4. Verify that the database now matches the Prisma schema.

   ```bash
   cd backend/apps/s6-notification
   npx prisma migrate diff \
     --from-url "$DATABASE_URL" \
     --to-schema-datamodel prisma/schema.prisma \
     --exit-code
   ```

   Expected: `No difference detected.`

5. Only after step 4 passes, record the migration as applied without running
   its SQL again.

   ```bash
   npx prisma migrate resolve --applied 20261217000000_s6_notification_owner
   ```

   This is the dangerous step: it marks the migration applied. Never run it
   before the schema matches.

If a concurrent build fails, it usually leaves an invalid index. Drop it
concurrently and retry:

```sql
DROP INDEX CONCURRENTLY IF EXISTS
  "s6_notification"."notification_task_owner_id_created_at_notification_id_idx";
```

Monitor the build with:

```sql
SELECT * FROM pg_stat_progress_create_index;
```

For future migrations, put the index in its own migration and write
`CREATE INDEX IF NOT EXISTS`, so a production index built concurrently makes
the deploy a no-op. If a maintenance window with blocked writes is acceptable,
the normal Prisma migration is simpler.

## Kafka

Compose runs one Apache Kafka 3.9 broker in KRaft mode (no ZooKeeper). The
devenv shell runs the same single-node KRaft layout locally on
`127.0.0.1:9092`, and `kafka topics` creates the same contract. The
`kafka-init` Compose job creates the topic contract once:

- `paylink.payments`
- `paylink.payment-results`
- `paylink.biller-events`
- `paylink.notifications`
- `paylink.audit`

Every service receives `KAFKA_BROKERS` and topic settings through platform
config. S3 publishes every payment event to `paylink.payments` (S7 analytics)
and terminal customer outcomes to `paylink.payment-results` (S6). S6 runs the
producer (outbox relay) and the payment-result consumer; both connect lazily so
services boot without waiting for Kafka. Set `OUTBOX_RELAY_ENABLED=false` or
`EVENTS_CONSUMER_ENABLED=false` to switch the loops off (tests do). Topic
auto-creation is disabled so a missing topic fails loudly.

## Compose stack

```bash
cd docker
docker compose --env-file .env up --build -d

docker compose ps
docker compose logs -f s3-payment-orchestration
curl -fsS http://localhost:3000/api/v1/health/ready

docker compose down          # keep volumes
docker compose down -v       # delete data
```

By default Compose starts `postgres`, `redis`, `kafka`, the one-shot `kafka-init`
job, one `migrate-<service>` job per service and the seven services. Portainer is
optional in the `tools` profile and is not started by default. Each app waits for
its own migration job to finish successfully.

Run or rebuild one service without touching the others:

```bash
docker compose up -d --build s3-payment-orchestration
docker compose logs -f s3-payment-orchestration
```

Hot reload for development:

```bash
docker compose -f docker-compose.yml -f docker-compose.override.yml up --build
```

From `devenv shell` the Docker CLI and Compose plugin are on `PATH`, so the same
Compose commands work without leaving the Nix shell.

Scaling needs no extra work because only S1 publishes a host port:

```bash
docker compose up -d --scale s3-payment-orchestration=3
```

## Container UI

Portainer CE is an optional local tool behind the `tools` Compose profile; start
it with `docker compose --profile tools up -d portainer`. It is then available at
`http://localhost:9000` (HTTP) and `https://localhost:9443`. Create the admin
account on first visit. Do not enable it on a public deployment, or put it behind
authentication and TLS.

## Nix development (devenv)

Nix users do not need Docker to run Postgres, Redis or Kafka:

```bash
direnv allow        # or: devenv shell
devenv up           # starts local Postgres, Redis and Kafka
kafka topics        # create the topic contract once
devenv gc           # optional: drop old Nix generations and reclaim store space
(cd backend/platform && npm ci && npm run build)
for app in backend/apps/*; do (cd "$app" && npm ci) || exit 1; done
cp backend/.env.example backend/.env
for app in backend/apps/*; do (cd "$app" && npx prisma generate) || exit 1; done
cd backend/apps/s1-access-security && npx prisma migrate dev && npm run start:dev
```

`devenv.nix` pins Node 24, Postgres 16, Redis, Kafka and the Prisma 6 engines.
Kafka is a single-node KRaft broker on `127.0.0.1:9092`; its data lives in
`$DEVENV_STATE/kafka` and `kafka reset` deletes it. `kafka up`, `kafka down`,
`kafka restart`, `kafka status`, `kafka logs`, `kafka list`, `kafka consume`
and `kafka produce` wrap the broker and CLI; `scripts/kafka.sh` works outside
the shell too. Do not run the Compose Kafka service and the devenv broker
together: both bind `127.0.0.1:9092`. The Compose broker advertises
`kafka:9092` on its internal network, so host-side clients should use the
devenv broker. The Docker CLI and Compose plugin are on `PATH` inside the dev
shell. Services connect to Kafka lazily (S6 relays the outbox and consumes
payment results), so they still boot while the broker is down. Non-Nix users
use the full Compose flow above.

## Known limits

- One database shared by seven services. Isolation is by schema, not by server.
  Moving a service to its own database means changing only its `DATABASE_URL`
  and running its migrations there.
- Kafka is deployed and topics are declared. Producing services relay their
  outbox rows and consumers deduplicate by `eventId`; a broker outage only
  delays events because the outbox rows stay durable.
- S1 is the only public entry point: it owns authentication, RBAC, webhook
  intake and the path-prefix gateway to S2–S7. The downstream services expose
  the same health contract on the internal network.
- The 46 documented operations are implemented behind the gateway; there is no
  remaining `501` business stub. Authentication is not faked.

## Deployment target comparison

The brief asks for a local deploy with health check and rollback, plus a
comparison of deployment options rather than a mandatory cloud deploy.

| Option | Cost | Scaling | Risk | Fit |
| --- | --- | --- | --- | --- |
| Local Docker Compose (current) | 0 | One machine; vertical only | Laptop sleep, disk loss, no TLS | Grading and demo |
| Single VM (Hetzner/DigitalOcean) + Compose | ~$5-20/month | Vertical; 7 services + Postgres + Kafka on one box | One host is a single point of failure; manual patching | Small production |
| Managed containers (Cloud Run/ECS/ACI) + managed Postgres/Kafka | Usage-based, $50+ at idle for 7 services + broker | Horizontal per service, autoscaling | More moving parts, network egress, per-service secrets | Real production |

Recommendation: keep Compose for the assignment and the demo; a single VM is
the cheapest credible deployment; managed containers only pay off when traffic
or availability requirements justify the operational cost.

### Local deploy, health check and rollback

```bash
cd docker && ../scripts/docker/up.sh
curl -fsS http://localhost:3000/api/v1/health/ready
# rollback: redeploy the previous image tag
PAYLINK_TAG=<previous-tag> ../scripts/docker/up.sh
```

`up.sh` waits for the migrate jobs before starting the services, so a failed
rollback leaves the old tag running rather than half-migrated.
