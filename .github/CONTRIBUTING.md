# Contributing

Read [`docs/engineering-handbook.md`](../docs/engineering-handbook.md) first.

## Workflow

1. Create a branch from `main`.
2. Make the smallest complete change. If it touches an API, update the
   controller, the DTO, `docs/api/openapi.yaml` and `docs/api/api-endpoints.md`
   together.
3. Run the backend checks from `backend/`:

   ```bash
   npm run format:check
   npm run lint
   npm run build
   npm test
   ```

4. Run the full verification from the repository root:

   ```bash
   ./scripts/verification/verify.sh
   ```

   `verify.sh` uses its own Compose project and alternate ports. Set
   `VERIFY_STACK=0` to skip the container smoke test.

5. If you changed `.puml` files, run
   `find docs -name '*.puml' -print0 | xargs -0 -r plantuml -checkonly`.
   Docs-only changes skip CI application jobs, so run it locally.
6. Open a pull request into `main`. The CI job named `ci` must pass and at least
   one approval is required before merge.

CI builds only the services you changed (platform/shared changes rebuild all),
caches `node_modules` and Docker layers, audits dependencies only when lockfiles
change, and runs the full Docker stack on `main` plus a nightly schedule. On a
PR the stack job checks Compose config only.

## Working with one service

| Task                   | Command                                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| Start local services   | `devenv up` (Postgres, Redis, Kafka)                                                                       |
| Create Kafka topics    | `kafka topics` (`kafka status`, `kafka reset`)                                                             |
| Install everything     | `cd backend/platform && npm ci && npm run build`, then `for app in apps/*; do (cd "$app" && npm ci); done` |
| Run S1 with hot reload | `cd backend/apps/s1-access-security && npm run start:dev`                                                  |
| Build one service      | `cd backend/apps/s3-payment-orchestration && npm run build`                                                |
| Build all services     | `cd backend && npm run build`                                                                              |

Inside the Nix shell, `devenv up` starts Postgres, Redis and a single-node
KRaft Kafka broker on `127.0.0.1:9092`. `kafka` wraps broker lifecycle, topic
creation and small producer/consumer helpers; `scripts/kafka.sh` does the same
outside the shell.

Each service has its own package, lockfile and schema. Run scripts from the
service directory so its Prisma client and `.env` apply. All services use the
same database; each service's Prisma schema binds its models to its own schema.

Database changes (from one service directory):

```bash
cd backend/apps/s3-payment-orchestration
npx prisma migrate dev           # writes a migration under prisma/migrations
```

Migrations must be tested on a fresh database and on the previous revision.
Never edit an applied migration.

## Pull request checklist

- [ ] The change is limited to the service(s) it belongs to.
- [ ] `format:check`, `lint`, `build` and `test` pass.
- [ ] Route changes have a contract test and matching OpenAPI entry.
- [ ] Schema changes include a forward-only migration with a backfill plan if
      data could be lost.
- [ ] `verify.sh` passes, or the reason it was skipped is in the PR.
- [ ] Docs, OpenAPI and diagrams are updated in the same PR.

Never commit `.env`, `node_modules/`, `dist/`, `coverage/`, `.devenv/` or
`.direnv/`.
