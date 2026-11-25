# PayLink — DevOps foundation

NestJS monorepo skeleton with a minimal `core-service`, PostgreSQL, Redis, an
optimized multi-stage Docker image, and GitHub Actions CI. No business logic is
included.

## Repository layout

```text
backend/
  apps/
    core-service/            # only app that boots; GET /health lives here
    biller-integration-hub/  # compile-only stub
    reconciliation-service/  # compile-only stub
  libs/                      # placeholder shared libraries
  prisma/                    # schema + committed initial migration
  test/unit/                 # health endpoint unit test
  package.json               # all backend scripts and dependencies
docker/                      # Dockerfile + compose files
scripts/verification/        # verify.sh
scripts/github/              # protect-main.sh
docs/, prompts/              # design documents (excluded from image context)
```

`backend/apps/core-service/src/` contains `config/`, `health/`,
`infrastructure/` and the seven subsystem placeholders. Empty directories keep
`.gitkeep` files.

## Local setup

Prerequisites: Node **24.21.0** (see `backend/.nvmrc`) and npm. All npm commands
run from `backend/`.

```bash
cd backend
cp .env.example .env
npm ci
npm run prisma:generate
npm run prisma:migrate:dev       # needs a running Postgres from .env
npm run start:dev                # core-service with tsx watch
```

`GET http://localhost:3000/health` returns `{"status":"ok"}` without touching
external services. `GET /health/ready` checks PostgreSQL and Redis and returns
HTTP 503 when either is unavailable.

The `.env` file is gitignored. `.env.example` contains development-only values.

If Prisma cannot detect OpenSSL on your host (for example on NixOS), generate the
client inside the pinned Node image instead:

```bash
cd backend
docker run --rm -v "$PWD":/app -w /app \
  -e DATABASE_URL='postgresql://build:build@localhost:5432/build?schema=public' \
  node:24-alpine sh -c 'apk add --no-cache openssl >/dev/null && npx prisma generate'
```

## Docker

The compose file lives in `docker/`, uses the repository root as build context,
and places all three services on the named `paylink-net` bridge network. Service
names (`postgres`, `redis`, `core-service`) resolve on that network.

```bash
# inspect the resolved config / network
docker compose -f docker/docker-compose.yml config
docker network inspect paylink-net

# production-style stack (builds image, runs migrations at startup)
docker compose -f docker/docker-compose.yml up --build -d
docker compose -f docker/docker-compose.yml logs -f core-service

# tear down (volumes included)
docker compose -f docker/docker-compose.yml down -v
```

Hot-reload development stack (bind mount + `tsx watch`, no rebuild on source edit):

```bash
docker compose -f docker/docker-compose.yml -f docker/docker-compose.override.yml up --build
```

Because `-f` is used, the override file is **not** loaded implicitly — pass it
explicitly as shown.

### Interactive shell (npm available)

The `shell` service uses the `development` stage, so npm, the full dependency
tree and the source bind mount are all available without installing anything on
the host. It is profile-gated, so `up` never starts it.

```bash
docker compose -f docker/docker-compose.yml -f docker/docker-compose.override.yml \
  --profile tools run --rm shell
```

Inside the shell you can run `npm ci`, `npm test`, `npm run lint`,
`npx prisma generate`, `npm run start:dev`, or even
`./scripts/verification/verify.sh` (bash, the Docker CLI and the socket are
available). Type `exit` (or press Ctrl-D) to leave; with `--rm` the container is
removed automatically.

On a rootless Docker host the socket is usually user-owned; set `DOCKER_SOCKET`
so the smoke test can reach it:

```bash
DOCKER_SOCKET=/run/user/$(id -u)/docker.sock \
  docker compose -f docker/docker-compose.yml -f docker/docker-compose.override.yml \
  --profile tools run --rm shell
```

`verify.sh` checks `localhost:3000` when run on the host. The `shell` service
sets `VERIFY_HEALTH_MODE=exec`, so its health checks run inside `core-service`
instead — this works on rootless hosts where `host.docker.internal` cannot reach
published ports.

### Rebuild / restart only the app

`--no-deps` is the key flag: it prevents Compose from recreating Postgres or
Redis when you rebuild or restart the application.

```bash
COMPOSE='docker compose -f docker/docker-compose.yml'

# rebuild + recreate only core-service; DB and cache keep running
$COMPOSE up -d --no-deps --build core-service

# restart only core-service (no rebuild)
$COMPOSE restart core-service

# recreate only core-service without rebuilding
$COMPOSE up -d --no-deps --force-recreate core-service

# stop/start infrastructure if needed
$COMPOSE stop postgres redis
$COMPOSE start postgres redis

# follow only one service
$COMPOSE logs -f core-service
```

## Testing and CI

Run from `backend/`:

```bash
npm run format:check
npm run lint
npm run build
npm test
npm run test:cov
```

From the repository root:

```bash
./scripts/verification/verify.sh
```

For changes to `.puml` files, validate diagrams directly:

```bash
find docs -name '*.puml' -print0 | xargs -0 -r plantuml -checkonly
```

`verify.sh` runs format, lint, build and unit tests, checks `.puml` syntax when
`plantuml` is installed, validates the compose file, and — when a Docker daemon
is available — starts the stack and polls `/health/ready` before tearing it down.
Docs-only changes skip CI application jobs, so run the diagram check locally.

`.github/workflows/ci.yml` runs on **every push and pull request**. A `changes`
job uses `dorny/paths-filter` to detect touched areas, then `lint`, `build`,
`test` and `verify` run only when their area changed. All job setup lives in the
reusable `.github/actions/setup-backend` composite action. The always-running
`ci` job is the single status check referenced by branch protection; it fails if
any applicable check failed and passes when checks were skipped (for example on
a documentation-only change).

Change detection groups files as follows:

| Job | Runs when changed files match |
| --- | --- |
| `lint`, `build`, `test` | `backend/**`, `.github/workflows/**`, `.github/actions/**`, `scripts/github/protect-main.sh` |
| `verify` | `docker/**`, `.dockerignore`, `scripts/verification/verify.sh`, `backend/package.json`, `backend/package-lock.json`, `backend/prisma/**`, `backend/tsconfig*.json`, `backend/nest-cli.json`, plus the CI files above |
| `ci` | Always; it is the required status check |

Docs-only changes (`README.md`, `docs/**`, `prompts/**`, `.github/*.md`,
`.github/ISSUE_TEMPLATE/**`, `.github/CODEOWNERS`, `.github/dependabot.yml`)
skip all application jobs.

## Branch protection

`scripts/github/protect-main.sh` applies the branch protection settings through
the GitHub CLI. Protection is **not** active until an admin applies it in GitHub
and verifies it there.

## Documentation

Phase 1 requirements are in `docs/requirements.md` and exported as `docs/requirements.pdf`.

## Benchmarking the Docker changes

```bash
COMPOSE='docker compose -f docker/docker-compose.yml'

# 0. guaranteed cold build (clears ALL builder caches -- expensive, run once)
docker builder prune -af
/usr/bin/time -f 'cold build: %e s' $COMPOSE build core-service

# 1. warm cache hit, no source change
/usr/bin/time -f 'cache-hit build: %e s' $COMPOSE build core-service

# 2. source-only change: only COPY backend/ + nest build should re-run
printf '\n// cache probe\n' >> backend/apps/core-service/src/main.ts
/usr/bin/time -f 'source-change build: %e s' $COMPOSE build core-service
sed -i '$ d' backend/apps/core-service/src/main.ts

# verify which steps were cached
$COMPOSE build --progress=plain core-service 2>&1 \
  | grep -E 'npm ci|npm prune|prisma generate|nest build|CACHED'
```

Expected cache-hit output: `npm ci`, `npm ci --omit=dev`, `npx prisma generate`
and `nest build` all show `CACHED`; only metadata/copy checks run.

Measure container startup separately from image build:

```bash
$COMPOSE up -d --no-deps --force-recreate core-service
/usr/bin/time -f 'time to ready: %e s' sh -c \
  'until curl -fs http://localhost:3000/health/ready >/dev/null; do sleep 0.2; done'
docker inspect --format 'started={{.State.StartedAt}} health={{.State.Health.Status}}' \
  paylink-core-service-1
```

## Verification checklist

| Command | Expected result |
| --- | --- |
| `cd backend && npm ci` | Clean install from `package-lock.json` |
| `npm run format:check` / `npm run lint` / `npm run build` / `npm test` | All pass |
| `docker compose -f docker/docker-compose.yml config --quiet` | Valid compose config |
| `docker network inspect paylink-net` | Named network with three attached services |
| `./scripts/verification/verify.sh` | All checks pass; `/health/ready` becomes healthy |
| `$COMPOSE up -d --no-deps --build core-service` | App rebuilt; Postgres/Redis status unchanged |
| Push to any branch / open a PR | CI workflow starts and reports the `ci` check |
