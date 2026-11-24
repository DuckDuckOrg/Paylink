# Conditional GitHub Actions CI

---

## User

@grilling
Context:
The repository uses GitHub Actions for CI. The current workflow runs linting, building, tests, and verification checks.

Task:
Update the GitHub Actions CI workflow to run jobs conditionally based on the files changed in a pull request.

Constraints:

- Detect changed files using an appropriate GitHub Actions mechanism.
- Run only the relevant checks when their corresponding files change.
- Ensure shared files (package.json, package-lock.json, configuration files, etc.) trigger the necessary checks.
- Changes to application source code must trigger relevant tests, linting, and build checks.
- Changes to documentation only should not trigger unnecessary application checks.
- Preserve Docker-based verification behavior.
- Ensure the workflow works for both pull_request and push events.
- Avoid duplicating workflow logic.
- Keep the required CI status checks compatible with GitHub branch protection.
- Use maintained versions of GitHub Actions.

Output:

1. Updated workflow files.
2. Brief explanation of the change-detection strategy.
3. List of file patterns associated with each CI job.
4. Any required changes to branch protection or required status checks.
5. Verification steps to confirm the workflow behaves correctly.

---

## Assistant

I'll inspect the repo first so the questions I ask are grounded in what's actually there.

**Tool: glob**

**Input:**

```json
{
  "pattern": ".github/workflows/*"
}
```

No files found

**Tool: glob**

**Input:**

```json
{
  "pattern": "*"
}
```

/home/duck/hard-disk/Development/Assignments/Paylink/docker/docker-compose.yml
/home/duck/hard-disk/Development/Assignments/Paylink/docker/docker-compose.override.yml
/home/duck/hard-disk/Development/Assignments/Paylink/docker/Dockerfile
/home/duck/hard-disk/Development/Assignments/Paylink/README.md
/home/duck/hard-disk/Development/Assignments/Paylink/scripts/verification/verify.sh
/home/duck/hard-disk/Development/Assignments/Paylink/scripts/github/protect-main.sh
/home/duck/hard-disk/Development/Assignments/Paylink/backend/eslint.config.mjs
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/reconciliation-service/src/main.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/reconciliation-service/src/main.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/reconciliation-service/src/main.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/biller-integration-hub/src/main.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/biller-integration-hub/src/main.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/biller-integration-hub/src/main.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/tsconfig.build.tsbuildinfo
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/app.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/app.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/main.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/app.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/cache/redis.service.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/cache/redis.service.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/cache/cache.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/cache/cache.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/cache/cache.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/cache/redis.service.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/database/prisma.service.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/database/prisma.service.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/database/prisma.service.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/database/database.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/database/database.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/infrastructure/database/database.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/health/health.controller.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/health/health.controller.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/health/health.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/health/health.service.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/health/health.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/health/health.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/health/health.service.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/health/health.service.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/health/health.controller.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/main.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/config/validation.schema.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/config/validation.schema.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/config/validation.schema.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/config/configuration.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/config/configuration.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/config/configuration.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/main.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s2-account-ledger/account-ledger.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s2-account-ledger/account-ledger.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s2-account-ledger/account-ledger.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s3-payment-orchestration/payment-orchestration.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s3-payment-orchestration/payment-orchestration.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s3-payment-orchestration/payment-orchestration.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s5-biller-catalog-integration/biller.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s5-biller-catalog-integration/biller.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s5-biller-catalog-integration/biller.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s4-fraud-risk/fraud-risk.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s4-fraud-risk/fraud-risk.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s4-fraud-risk/fraud-risk.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s6-notification/notification.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s6-notification/notification.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s6-notification/notification.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s7-reconciliation-reporting/reconciliation.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s7-reconciliation-reporting/reconciliation.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s7-reconciliation-reporting/reconciliation.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s1-access-security/access-security.module.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s1-access-security/access-security.module.js.map
/home/duck/hard-disk/Development/Assignments/Paylink/backend/dist/core-service/src/subsystems/s1-access-security/access-security.module.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/package-lock.json
/home/duck/hard-disk/Development/Assignments/Paylink/backend/tsconfig.build.json
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/ansi-colors/README.md
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/ansi-colors/symbols.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/ansi-colors/LICENSE
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/ansi-colors/package.json
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/ansi-colors/index.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/defaults/README.md
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/defaults/LICENSE
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/defaults/package.json
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/defaults/index.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/defaults/test.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/ansi-colors/types/index.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/@sinonjs/commons/README.md
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/source-map.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/@sinonjs/commons/LICENSE
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/@sinonjs/commons/package.json
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/dist/source-map.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/README.md
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/source-map.d.ts
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/LICENSE
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/package.json
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/send/README.md
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/send/LICENSE
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/send/package.json
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/send/index.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/lib/source-node.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/lib/binary-search.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/lib/mapping-list.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/lib/read-wasm.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/lib/array-set.js
/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/source-map/lib/mappings.wasm

(Results are truncated: showing first 100 results. Consider using a more specific path or pattern.)

---

## Assistant

_Thinking:_

Glob .github/workflows/\* returned no files? Maybe hidden files excluded by default. Let me check with hidden true, and shell find. Also need to see repo root listing excluding node_modules.

**Tool: glob**

**Input:**

```json
{
  "pattern": ".github/workflows/*",
  "hidden": true
}
```

/home/duck/hard-disk/Development/Assignments/Paylink/.github/workflows/ci.yml

**Tool: shell**

**Input:**

```json
{
  "command": "find . -maxdepth 3 -path './backend/node_modules' -prune -o -path './backend/dist' -prune -o -type f -print | sort"
}
```

./backend/.env.example
./backend/eslint.config.mjs
./backend/nest-cli.json
./backend/.nvmrc
./backend/package.json
./backend/package-lock.json
./backend/.prettierrc
./backend/prisma/schema.prisma
./backend/tsconfig.build.json
./backend/tsconfig.json
./docker/docker-compose.override.yml
./docker/docker-compose.yml
./docker/Dockerfile
./.dockerignore
./docs/design/domain-class.puml
./docs/design/er.puml
./docs/design/seq-pay-a-bill.puml
./docs/design/seq-refund-failed-payment.puml
./docs/design/state.puml
./docs/design/use-case.puml
./docs/requirements.md
./.git/COMMIT_EDITMSG
./.git/config
./.git/description
./.git/FETCH_HEAD
./.git/HEAD
./.git/hooks/applypatch-msg.sample
./.git/hooks/commit-msg.sample
./.git/hooks/fsmonitor-watchman.sample
./.git/hooks/post-update.sample
./.git/hooks/pre-applypatch.sample
./.git/hooks/pre-commit.sample
./.git/hooks/pre-merge-commit.sample
./.git/hooks/prepare-commit-msg.sample
./.git/hooks/pre-push.sample
./.git/hooks/pre-rebase.sample
./.git/hooks/pre-receive.sample
./.git/hooks/push-to-checkout.sample
./.git/hooks/sendemail-validate.sample
./.git/hooks/update.sample
./.github/CODEOWNERS
./.github/CONTRIBUTING.md
./.github/dependabot.yml
./.github/ISSUE_TEMPLATE/bug_report.yml
./.github/ISSUE_TEMPLATE/config.yml
./.github/ISSUE_TEMPLATE/feature_request.yml
./.github/PULL_REQUEST_TEMPLATE.md
./.github/SECURITY.md
./.github/workflows/ci.yml
./.gitignore
./.git/index
./.git/info/exclude
./.git/logs/HEAD
./.git/ORIG_HEAD
./prompts/opencode-architecture.md
./prompts/opencode-docker.md
./prompts/opencode-domain.md
./prompts/opencode-er.md
./prompts/opencode-seq-pay-a-bill.md
./prompts/opencode-seq-refund-failed-payment.md
./prompts/opencode-state-diagram.md
./prompts/opencode-usecase.md
./prompts/prompt-log.md
./prompts/tables/opencode-architecture-table.md
./prompts/tables/opencode-docker-table.md
./prompts/tables/opencode-domain-table.md
./prompts/tables/opencode-er-table.md
./prompts/tables/opencode-seq-pay-a-bill-table.md
./prompts/tables/opencode-seq-refund-failed-payment-table.md
./prompts/tables/opencode-state-diagram-table.md
./prompts/tables/opencode-usecase-table.md
./README.md
./scripts/github/protect-main.sh
./scripts/verification/verify.sh

**Tool: shell**

**Input:**

```json
{
  "command": "git status --short && git log -5 --oneline"
}
```

?? backend/test/integration/
df151c0 (HEAD -> refs/heads/ci/run-tests-on-change, refs/remotes/origin/main, refs/heads/main) docs(prompts): update prompt-log table format
01fd38e (refs/remotes/origin/docs/prompts, refs/heads/docs/prompts) docs(prompts): update prompt-log table format
754e91a build(deps): bump actions/checkout from 4 to 7
8e38de4 build(deps): bump actions/checkout from 4 to 7
0b44b72 docs(repo): add contributor docs and README

---

## Assistant

_Thinking:_

Need to read CI workflow, verify.sh, protect-main.sh, package.json, maybe docker compose, README for CI context, CONTRIBUTING. Also check git branch/history. Use parallel reads.

**Tool: read**

**Input:**

```json
{
  "path": ".github/workflows/ci.yml"
}
```

Read file .github/workflows/ci.yml, lines 1-54
1: name: CI
2:
3: on:
4: push:
5: pull_request:
6:
7: permissions:
8: contents: read
9:
10: concurrency:
11: group: ci-${{ github.ref }}
12: cancel-in-progress: true
13:
14: defaults:
15: run:
16: working-directory: backend
17:
18: env:
19: # Prisma generate needs a syntactically valid URL but does not contact the DB.
20: DATABASE_URL: postgresql://ci:ci@localhost:5432/ci?schema=public
21: REDIS_URL: redis://localhost:6379
22:
23: jobs:
24: build:
25: name: build
26: runs-on: ubuntu-latest
27: steps:
28: - name: Check out repository
29: uses: actions/checkout@v7
30:
31: - name: Set up Node.js
32: uses: actions/setup-node@v4
33: with:
34: node-version-file: backend/.nvmrc
35: cache: npm
36: cache-dependency-path: backend/package-lock.json
37:
38: - name: Install dependencies from lockfile
39: run: npm ci
40:
41: - name: Generate Prisma client
42: run: npm run prisma:generate
43:
44: - name: Check formatting
45: run: npm run format:check
46:
47: - name: Lint
48: run: npm run lint
49:
50: - name: Build all NestJS apps
51: run: npm run build
52:
53: - name: Test
54: run: npm test -- --runInBand

**Tool: read**

**Input:**

```json
{
  "path": "scripts/verification/verify.sh"
}
```

Read file scripts/verification/verify.sh, lines 1-48
1: #!/usr/bin/env bash
2: set -euo pipefail
3:
4: ROOT*DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
5: BACKEND_DIR="$ROOT_DIR/backend"
6: COMPOSE_FILE="$ROOT_DIR/docker/docker-compose.yml"
7: 
8: printf '\n== format check ==\n'
9: (cd "$BACKEND_DIR" && npm run format:check)
10:
11: printf '\n== lint ==\n'
12: (cd "$BACKEND_DIR" && npm run lint)
13: 
14: printf '\n== build ==\n'
15: (cd "$BACKEND_DIR" && npm run build)
16:
17: printf '\n== unit tests ==\n'
18: (cd "$BACKEND_DIR" && npm test -- --runInBand)
19: 
20: printf '\n== compose config ==\n'
21: docker compose -f "$COMPOSE_FILE" config --quiet
22:
23: if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
24: printf '\n== docker smoke test ==\n'
25: docker compose -f "$COMPOSE_FILE" up --build -d
26:   trap 'docker compose -f "$COMPOSE_FILE" down -v' EXIT
27:
28: ready=false
29: for * in $(seq 1 45); do
30:     if node -e "fetch('http://localhost:3000/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
31:       ready=true
32:       break
33:     fi
34:     sleep 2
35:   done
36: 
37:   if [ "$ready" != true ]; then
38: echo 'GET /health/ready did not become healthy in time' >&2
39: docker compose -f "$COMPOSE_FILE" logs --tail=100 >&2
40: exit 1
41: fi
42:
43: node -e "fetch('http://localhost:3000/health').then(r => r.text()).then(t => console.log('GET /health ->', t))"
44: else
45: printf '\nDocker daemon unavailable; skipped compose smoke test.\n'
46: fi
47:
48: printf '\nAll verification checks passed.\n'

**Tool: read**

**Input:**

```json
{
  "path": "scripts/github/protect-main.sh"
}
```

Read file scripts/github/protect-main.sh, lines 1-39
1: #!/usr/bin/env bash
2: set -euo pipefail
3:
4: : "${OWNER:?Set OWNER to the GitHub user or organisation}"
5: : "${REPO:?Set REPO to the repository name}"
6:
7: if ! command -v gh >/dev/null 2>&1; then
8: echo 'GitHub CLI (gh) is required: https://cli.github.com' >&2
9: exit 1
10: fi
11:
12: gh auth status >/dev/null
13:
14: echo 'Applying branch protection to main...'
15: gh api --method PUT "repos/$OWNER/$REPO/branches/main/protection" --input - <<'JSON'
16: {
17: "required_status_checks": {
18: "strict": true,
19: "contexts": ["build"]
20: },
21: "enforce_admins": true,
22: "required_pull_request_reviews": {
23: "required_approving_review_count": 1,
24: "dismiss_stale_reviews": true,
25: "require_code_owner_reviews": false,
26: "require_last_push_approval": false
27: },
28: "restrictions": null,
29: "required_linear_history": true,
30: "required_conversation_resolution": true,
31: "allow_force_pushes": false,
32: "allow_deletions": false,
33: "block_creations": false
34: }
35: JSON
36:
37: echo 'Branch protection applied.'
38: echo 'Verify it in GitHub: Settings -> Branches -> main (look for a shield icon).'
39: echo 'The "build" check must have run at least once on main before it can be required.'

**Tool: read**

**Input:**

```json
{
  "path": "backend/package.json"
}
```

Read file backend/package.json, lines 1-70
1: {
2: "name": "paylink",
3: "version": "0.0.1",
4: "private": true,
5: "description": "PayLink backend skeleton: DevOps foundation",
6: "engines": {
7: "node": "24.21.0"
8: },
9: "scripts": {
10: "build": "nest build core-service && nest build biller-integration-hub && nest build reconciliation-service",
11: "format": "prettier --write \"{apps,libs,test}/**/\*.ts\"",
12: "format:check": "prettier --check \"{apps,libs,test}/**/_.ts\"",
13: "lint": "eslint \"{apps,libs,test}/\*\*/_.ts\" --max-warnings 0",
14: "test": "jest",
15: "test:cov": "jest --coverage",
16: "prisma:generate": "prisma generate",
17: "prisma:migrate:dev": "prisma migrate dev",
18: "prisma:migrate:deploy": "prisma migrate deploy",
19: "start": "tsx apps/core-service/src/main.ts",
20: "start:dev": "tsx watch apps/core-service/src/main.ts",
21: "start:prod": "node dist/core-service/src/main.js"
22: },
23: "dependencies": {
24: "@nestjs/common": "^11.0.0",
25: "@nestjs/config": "^4.0.0",
26: "@nestjs/core": "^11.0.0",
27: "@nestjs/platform-express": "^11.0.0",
28: "@prisma/client": "^6.0.0",
29: "ioredis": "^5.4.0",
30: "joi": "^17.13.0",
31: "prisma": "^6.0.0",
32: "reflect-metadata": "^0.2.0",
33: "rxjs": "^7.8.0"
34: },
35: "devDependencies": {
36: "@eslint/js": "^9.0.0",
37: "@nestjs/cli": "^11.0.0",
38: "@nestjs/schematics": "^11.0.0",
39: "@nestjs/testing": "^11.0.0",
40: "@types/express": "^5.0.0",
41: "@types/jest": "^29.5.0",
42: "@types/node": "^24.0.0",
43: "@types/supertest": "^6.0.0",
44: "eslint": "^9.0.0",
45: "eslint-config-prettier": "^10.0.0",
46: "globals": "^15.0.0",
47: "jest": "^29.0.0",
48: "prettier": "^3.4.0",
49: "supertest": "^7.0.0",
50: "ts-jest": "^29.0.0",
51: "tsx": "^4.19.0",
52: "typescript": "^5.7.0",
53: "typescript-eslint": "^8.0.0"
54: },
55: "jest": {
56: "moduleFileExtensions": ["js", "json", "ts"],
57: "rootDir": ".",
58: "testRegex": "._\\.spec\\.ts$",
59:     "transform": {
60:       "^.+\\.(t|j)s$": ["ts-jest", { "tsconfig": "tsconfig.json" }]
61: },
62: "collectCoverageFrom": ["apps/\*\*/_.ts", "!apps/**/\*.module.ts", "!apps/**/main.ts"],
63: "coverageDirectory": "./coverage",
64: "testEnvironment": "node",
65: "moduleNameMapper": {
66: "^@app/(._)$": "<rootDir>/apps/core-service/src/$1",
67: "^@libs/(._)$": "<rootDir>/libs/$1"
68: }
69: }
70: }

**Tool: read**

**Input:**

```json
{
  "path": ".github/CONTRIBUTING.md"
}
```

Read file .github/CONTRIBUTING.md, lines 1-43
1: # Contributing
2:
3: ## Workflow
4:
5: 1. Create a branch from `main`.
6: 2. Make the change and keep it minimal.
7: 3. Run `./scripts/verification/verify.sh`.
8: 4. Open a pull request into `main`. The CI job named `build` must pass and at least
9: one approval is required before merge.
10:
11: Never commit `.env`, `node_modules/`, `dist/`, or `coverage/`.
12:
13: ## Enabling branch protection on GitHub
14:
15: These steps must be performed by a repository admin **on GitHub**. They cannot be
16: enabled by files in the repository; this document only records the required
17: settings. Do not claim protection is active until GitHub shows it.
18:
19: 1. Push the repository to GitHub and confirm the `CI` workflow has run at least
20: once on `main` (the `build` check must exist before it can be required).
21: 2. Open **Settings → Branches → Branch protection rules → Add rule**.
22: 3. Branch name pattern: `main`.
23: 4. Enable **Require a pull request before merging**.
24: 5. Enable **Require approvals** and set it to `1`.
25: 6. Enable **Dismiss stale pull request approvals when new commits are pushed**.
26: 7. Enable **Require status checks to pass before merging**.
27: 8. Enable **Require branches to be up to date before merging**.
28: 9. Search for and add the status check named `build`.
29: 10. Enable **Require conversation resolution before merging**.
30: 11. Enable **Include administrators**.
31: 12. Disable **Allow force pushes** and **Allow deletions**.
32: 13. Click **Create** and verify that `main` shows a shield icon.
33:
34: ### Applying the same settings with the GitHub CLI
35:
36: After setting `OWNER` and `REPO`, run:
37:
38: `bash
39: OWNER=your-user-or-org REPO=paylink ./scripts/github/protect-main.sh
40: `
41:
42: The script uses the classic Branch Protection API. Confirm the result in the
43: GitHub UI; exit code 0 alone is not proof that the rule is active.

---

## Assistant

_Thinking:_

Interesting: CI workflow currently has single job "build" and doesn't include verify.sh. The task says "current workflow runs linting, building, tests, and verification checks", maybe they expect verify.sh in workflow? Current ci.yml just format, lint, build, test. Maybe verify checks refer to format/lint/build/test. But "Preserve Docker-based verification behavior" suggests maybe there is a verification job somewhere? Let me search repo for verify.sh references in workflow or elsewhere. Also check git branches, maybe uncommitted changes. Need facts: paths, patterns, existing jobs, status checks, docker. Also need know if user expects changes on docs only. Need decide strategy: paths filter with dorny/paths-filter or native job-level if with changed files using git diff? For push and PR. Need consider required status checks compatibility: with conditional jobs skipped, required checks remain "pending" and block merges. Standard solution: always run a "gate" job (single required check) that depends on conditional jobs and always reports success/skipped appropriately, or use required checks as bypass with rulesets? Need ask user preference for gating.

Need also know if there are multiple apps under backend/apps etc, and test layout. Let's explore with shell find excluding node_modules/dist. Also check branch status, untracked tests. Also search for "verify" in workflows etc.

Need follow grilling skill: work design tree rounds. Need dispatch sub-agent for facts when frontier requires environment facts. We have some facts ourselves. Maybe dispatch subagent to thoroughly map CI-related files and scripts, what jobs exist, what paths, status checks, Docker usage. Task says "finding facts is your job"; use subagent with fresh context. Our own reads already did some. Need maybe explore agent for thorough analysis of repo structure & CI references. Let's do that, plus maybe ask first-round questions independent of results. Need determine frontier decisions.

Design tree decisions likely:

1. Change-detection mechanism: native `dorny/paths-filter` vs custom git diff vs native `paths` filters in separate workflows. Constraint "avoid duplicating workflow logic" + "works for both pull_request and push" suggests use dorny/paths-filter with a reusable "changes" job producing outputs, then conditional jobs. Need ask if adding third-party action allowed or prefer no third-party (git diff via actions/checkout fetch-depth). "Use maintained versions" - dorny/paths-filter v3 maybe maintained. Need check latest version maybe v3.0.2; as of 2026 maybe v4? Need fact lookup with web or subagent? Could search web. But decision first: third-party action acceptable? Recommended yes, dorny/paths-filter (maintained). Alternative: use `tj-actions/changed-files` (had security incident) or custom script. We can recommend paths-filter.

2. Granularity of jobs: current single job named `build` required. Need decide whether to split into separate jobs (lint, build, test, verify) or keep one job with conditional steps. Requirement "run only relevant checks when their corresponding files change" and "list file patterns associated with each CI job" implies multiple jobs. But branch protection compatibility requires stable required check names. Could either:

- Keep `build` job as required umbrella: all actual checks are steps within it, conditionally run via outputs. Then no new required checks, docs-only PRs have build job success with skipped steps. This avoids duplicating logic and branch protection changes, but "file patterns associated with each CI job" only one job (patterns per step).
- Split into jobs: `lint`, `build`, `test`, `verify` (Docker), each conditional with `if: needs.changes.outputs...`. Then required checks would need all job names always present; GitHub treats skipped required checks as pending, blocking merges. Solution: add always-running gate job `ci` that depends on all jobs and reports success if all relevant jobs succeeded/skipped; require only `ci` in branch protection. Or use `if: always()` on gate with logic checking needs results. Need ask user. Recommended: gate job approach? Let's think.

Constraint "Keep the required CI status checks compatible with GitHub branch protection" typically means don't create conditional required checks that stay pending. Either keep single required `build` job or add `ci` gate job. Which is better? They want list of patterns per CI job; multiple jobs with gate. But "avoid duplicating workflow logic" can be achieved with reusable composite action or anchors? YAML anchors supported? GitHub Actions supports YAML anchors? Yes as of 2025? Actually GitHub Actions now supports YAML anchors? Historically not, but since 2025 maybe yes. Still can use reusable workflow or composite action. Need decide.

Need know what "verification checks" means: verify.sh includes format, lint, build, unit tests, docker compose config, docker smoke test. Current CI doesn't run it. The task states preserve Docker-based verification behavior; maybe they expect a verification job that runs verify.sh with Docker. But currently absent? Maybe another branch has it? Let's search all refs for workflow content. Use git grep across refs? Need facts. Let's dispatch subagent (explore) to map everything. Also websearch for maintained actions versions. Could do parallel.

**Tool: subagent**

**Input:**

```json
{
  "agent": "explore",
  "description": "Map CI and verification setup",
  "prompt": "Very thorough exploration of the repository at /home/duck/hard-disk/Development/Assignments/Paylink. I need facts, not decisions. Report with file:line citations:\n1. All GitHub Actions workflow files (including other branches/refs if discoverable via git), their jobs, steps, triggers, action versions, and required check job names.\n2. Every reference to scripts/verification/verify.sh, Docker compose/Dockerfile, branch protection, and required status checks anywhere in the repo (docs, scripts, README, CONTRIBUTING).\n3. The source tree relevant to CI: where app source, libs, tests, Prisma schema, configs, package files, docs live. Exclude node_modules, dist, coverage. Include untracked files.\n4. Any existing path-filtering, changed-file detection, reusable workflows, composite actions, or CI-related helper scripts.\n5. Current git branch/refs state and what the committed CI workflow looks like on each local/remote branch if it differs.\nDo not modify anything. Be concise but complete."
}
```

<subagent sessionID="ses_df13de3fbffedSCrSv0NKt8SVD" state="completed">
## 1. GitHub Actions workflows

**Only one workflow file exists on the working tree and on every discovered ref:**  
`/home/duck/hard-disk/Development/Assignments/Paylink/.github/workflows/ci.yml`

- Name `CI`: line 1.
- Triggers: `push` and `pull_request` only — no branch/path filters: lines 3–5.
- `permissions: contents: read`: lines 7–8.
- `concurrency`: group `ci-${{ github.ref }}`, `cancel-in-progress: true`: lines 10–12.
- `defaults.run.working-directory: backend`: lines 14–16.
- Env: dummy `DATABASE_URL`, `REDIS_URL`: lines 18–21.

**Single job:** key `build`, display `name: build`, `runs-on: ubuntu-latest`: lines 23–26.

| Step | Name in file                       | Command / action                                                                                                               | Citation                                                                              |
| ---- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| 1    | Check out repository               | `actions/checkout@v7`                                                                                                          | `/home/duck/hard-disk/Development/Assignments/Paylink/.github/workflows/ci.yml:28-29` |
| 2    | Set up Node.js                     | `actions/setup-node@v4`; `node-version-file: backend/.nvmrc`; `cache: npm`; `cache-dependency-path: backend/package-lock.json` | `:31-36`                                                                              |
| 3    | Install dependencies from lockfile | `npm ci`                                                                                                                       | `:38-39`                                                                              |
| 4    | Generate Prisma client             | `npm run prisma:generate`                                                                                                      | `:41-42`                                                                              |
| 5    | Check formatting                   | `npm run format:check`                                                                                                         | `:44-45`                                                                              |
| 6    | Lint                               | `npm run lint`                                                                                                                 | `:47-48`                                                                              |
| 7    | Build all NestJS apps              | `npm run build`                                                                                                                | `:50-51`                                                                              |
| 8    | Test                               | `npm test -- --runInBand`                                                                                                      | `:53-54`                                                                              |

**Required check name:** `build` (job display name and key at `:24-25`), referenced as the required context in `/home/duck/hard-disk/Development/Assignments/Paylink/scripts/github/protect-main.sh:17-20`, `/home/duck/hard-disk/Development/Assignments/Paylink/.github/CONTRIBUTING.md:8,19-20,26-28`, `/home/duck/hard-disk/Development/Assignments/Paylink/README.md:137-138`, and `/home/duck/hard-disk/Development/Assignments/Paylink/.github/PULL_REQUEST_TEMPLATE.md:12`.

**CI-adjacent config:** Dependabot checks `github-actions` weekly: `/home/duck/hard-disk/Development/Assignments/Paylink/.github/dependabot.yml:9-13` (npm also weekly at `:3-7`; its `directory` is `'/'`, though the lockfile is under `backend/`).

## 2. References to verification, Docker, protection, required checks

### Canonical docs/scripts

- `verify.sh`:
  - `/home/duck/hard-disk/Development/Assignments/Paylink/scripts/verification/verify.sh:1-48` (script itself; format/lint/build/test at `:8-18`, compose config at `:20-21`, optional smoke test at `:23-46`).
  - `/home/duck/hard-disk/Development/Assignments/Paylink/README.md:20,124-132,190`
  - `/home/duck/hard-disk/Development/Assignments/Paylink/.github/CONTRIBUTING.md:7`
  - `/home/duck/hard-disk/Development/Assignments/Paylink/.github/PULL_REQUEST_TEMPLATE.md:10`
- Docker compose / Dockerfile:
  - `/home/duck/hard-disk/Development/Assignments/Paylink/docker/Dockerfile:1-66` (multi-stage `base`, `deps`, `prisma`, `build`, `development`, `production-deps`, `production`).
  - `/home/duck/hard-disk/Development/Assignments/Paylink/docker/docker-compose.yml:1-87`; Dockerfile referenced at `:48`; services `postgres` `:8-26`, `redis` `:28-43`, `core-service` `:45-78`; named network `:80-83`; volumes `:85-87`.
  - `/home/duck/hard-disk/Development/Assignments/Paylink/docker/docker-compose.override.yml:1-14` (development target `tsx watch` + bind mount).
  - `/home/duck/hard-disk/Development/Assignments/Paylink/scripts/verification/verify.sh:6,21,25-26,39`
  - `/home/duck/hard-disk/Development/Assignments/Paylink/README.md:19,59-85,93,147-180,188`
  - `/home/duck/hard-disk/Development/Assignments/Paylink/.dockerignore:1-5,8-17,24-30`
  - `/home/duck/hard-disk/Development/Assignments/Paylink/.github/SECURITY.md:8-10`
- Branch protection / required status checks:
  - `/home/duck/hard-disk/Development/Assignments/Paylink/scripts/github/protect-main.sh:4-5,7-12,14-19,21-39` — classic API `PUT repos/$OWNER/$REPO/branches/main/protection`, `strict: true`, `contexts: ["build"]`, 1 approval, linear history, conversation resolution; code-owner review required is `false` at `:25`.
  - `/home/duck/hard-disk/Development/Assignments/Paylink/.github/CONTRIBUTING.md:13-43` — admin-only manual steps; docs explicitly say protection is not active until GitHub shows it at `:15-17,42-43`.
  - `/home/duck/hard-disk/Development/Assignments/Paylink/README.md:21,134-145,192`
  - `/home/duck/hard-disk/Development/Assignments/Paylink/.github/CODEOWNERS:1-2` — placeholder `* @OWNER`.
  - `/home/duck/hard-disk/Development/Assignments/Paylink/.github/PULL_REQUEST_TEMPLATE.md:7-12`.
  - `/home/duck/hard-disk/Development/Assignments/Paylink/docs/requirements.md` has **no GitHub branch-protection/status-check instruction**; only generic CI/testability mentions at `:26,212,228`. The match at `:769` is “stale status checked” in a data-integrity row, not GitHub checks.

### Prompt transcripts/logs (verbatim session records, not repository CI config)

- `/home/duck/hard-disk/Development/Assignments/Paylink/prompts/prompt-log.md`: Docker/CI/protection rows `:49-56`; exact term lines — `verify.sh` `:52`, compose `:49,50,55`, Dockerfile `:49,50,52,54,55,56`, branch protection `:50,51`, changed-code requirement `:50`.
- `/home/duck/hard-disk/Development/Assignments/Paylink/prompts/tables/opencode-docker-table.md`: `verify.sh` `:10`, compose `:7,8,13`, Dockerfile `:7,8,10,12,13,14`, branch protection `:8,9`, changed-code requirement `:8`.
- `/home/duck/hard-disk/Development/Assignments/Paylink/prompts/opencode-docker.md` contains 390 matching lines across the term families:
  - `verify.sh` — 48 matches at lines `1238,1254,1309,1354,1403,1443,1457,1511,1698,1721,1728,1753,1800,1842,1991,2124,3318,3332,3448,3450,4094,4182,4187,4355,4381,4399,4474,4507,4529,5087,6727,6729,7129,7173,7181,9202,9467,9739,9740,9741,9885,10094,10099,10135,10204,10207,10234,10263`.
  - branch protection / status checks — 81 matches at lines `517,666,671,675,677,753,759,887,889,890,985,989,1003,1005,1006,1007,1046,1062,1094,1101,1125,1176,1187,1208,1216,1238,1246,1281,1321,1363,1428,1431,1451,1465,1493,1502,1529,1531,1700,1721,1728,1734,1753,1757,1785,1800,1808,1842,1991,2125,3351,3361,3362,3374,3379,3440,3450,4094,4195,4196,4200,4260,4381,4507,4529,10136,10215,10217,10220,10263`.
  - Docker compose / Dockerfile — 301 matches at lines `8,373,654,658,663,664,751,774,836,844,877,921,985,994,999,1018,1019,1043,1070,1081,1083,1086,1108,1109,1137,1138,1183,1193,1212,1224,1232,1236,1260,1262,1277,1299,1338,1346,1377,1389,1445,1459,1517,1692,1693,1694,1727,1735,1751,1753,1798,1800,1842,2025,2118,2119,2120,3172,3174,3177,3237,3267,3293,3308,3328,3332,3336,3337,3448,3465,4036,4040,4090,4143,4144,4148,4156,4157,4161,4169,4174,4183,4368,4397,4399,4401,4409,4427,4474,4476,4484,4490,4507,5025,5042,5045,5071,5077,5087,5095,5101,5109,5119,6064,6065,6066,6069,6072,6073,6074,6077,6096,6224,6252,6260,6266,6282,6307,6401,6403,6486,6494,6500,6520,6544,6644,6725,6727,6737,6811,7068,7410,7412,7415,7419,7426,7439,7447,7451,7471,7473,7485,7489,7490,7503,7546,7550,7588,7625,7629,7830,7831,7832,7866,7868,7888,8126,8164,8261,8385,8393,8395,8405,8409,8410,8423,8470,8474,8512,8553,8557,8635,8636,8640,8733,8837,8902,8911,8940,8942,8958,8959,8965,8968,8984,9052,9058,9076,9078,9079,9146,9152,9159,9180,9190,9194,9198,9200,9201,9219,9251,9252,9256,9264,9314,9344,9345,9349,9361,9366,9374,9376,9388,9400,9410,9414,9450,9456,9462,9473,9502,9536,9555,9559,9592,9596,9620,9621,9644,9784,9785,9786,9787,9788,9789,9790,9791,9792,9793,9794,9795,9871,9881,9893,9895,9896,10002,10010,10011,10015,10028,10040,10056,10057,10061,10095,10134,10181,10182,10183,10189,10233,10263,10277,10280,10284,10286,10290,10298,10314,10323,10342,10389,10409,10487,10497,10503,10515,10521,10537,10598,10658,10797,10801,10893,10903,10909,10921,10927,10943,11027,11109,11178,11184,11196,11202,11218,11365,11371,11379,11387`.
  - changed-code / path-filtering discussion (no implementation): `:1165,1214,1226,1240,1256,1301,1342,1383`.

## 3. CI-relevant source tree

Excluding `backend/node_modules/`, `backend/dist/`, `backend/coverage/`; these are ignored at `/home/duck/hard-disk/Development/Assignments/Paylink/.gitignore:1-10` and excluded from Docker context at `/home/duck/hard-disk/Development/Assignments/Paylink/.dockerignore:8-17`.

- Layout documented in `/home/duck/hard-disk/Development/Assignments/Paylink/README.md:7-27`.
- Apps: `/home/duck/hard-disk/Development/Assignments/Paylink/backend/apps/core-service/src/main.ts:1-14`, `app.module.ts`, `config/`, `health/health.controller.ts`, `health/health.service.ts`, `infrastructure/cache/`, `infrastructure/database/`, seven `subsystems/s1…s7/` module folders. Stub apps: `/home/duck/hard-disk/Development/Assignments/Paylink/backend/apps/biller-integration-hub/src/main.ts:1-7` and `/home/duck/hard-disk/Development/Assignments/Paylink/backend/apps/reconciliation-service/src/main.ts:1-7`.
- Libs (placeholders): `/home/duck/hard-disk/Development/Assignments/Paylink/backend/libs/contracts/.gitkeep`, `shared-kernel/.gitkeep`, `testing/.gitkeep`.
- Tests: `/home/duck/hard-disk/Development/Assignments/Paylink/backend/test/unit/health.controller.spec.ts:1-50`; placeholder dirs `test/contract/`, `test/e2e/`, `test/factories/`, `test/fixtures/`, `test/helpers/`; **untracked** `/home/duck/hard-disk/Development/Assignments/Paylink/backend/test/integration/.gitkeep` (0 bytes). Jest config at `/home/duck/hard-disk/Development/Assignments/Paylink/backend/package.json:55-69` (`testRegex: .*\.spec\.ts$`).
- Prisma: `/home/duck/hard-disk/Development/Assignments/Paylink/backend/prisma/schema.prisma:1-16`; migration `/home/duck/hard-disk/Development/Assignments/Paylink/backend/prisma/migrations/20261123000000_init/migration.sql`; `migration_lock.toml`.
- Package/config: `/home/duck/hard-disk/Development/Assignments/Paylink/backend/package.json:1-70` (scripts `:9-22`), `package-lock.json`, `/home/duck/hard-disk/Development/Assignments/Paylink/backend/.nvmrc:1` (`24.21.0`), `.prettierrc`, `nest-cli.json:1-31`, `tsconfig.json:1-28`, `tsconfig.build.json:1-8`, `eslint.config.mjs:1-29`, `.env.example:1-5`.
- Docker/scripts: `docker/Dockerfile`, `docker/docker-compose.yml`, `docker/docker-compose.override.yml`, `scripts/verification/verify.sh`, `scripts/github/protect-main.sh`.
- Docs: `/home/duck/hard-disk/Development/Assignments/Paylink/README.md`, `/home/duck/hard-disk/Development/Assignments/Paylink/docs/requirements.md`, `docs/design/*.puml`, `/home/duck/hard-disk/Development/Assignments/Paylink/prompts/*.md`, `prompts/tables/*.md`.
- GitHub metadata: `.github/workflows/ci.yml`, `.github/CONTRIBUTING.md`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/SECURITY.md`, `.github/CODEOWNERS`, `.github/dependabot.yml`, `.github/ISSUE_TEMPLATE/*.yml`.

## 4. Path filtering / changed-file detection / reusable or composite actions / helpers

- **No path filters** (`paths`, `paths-ignore`) and no `workflow_dispatch`, `workflow_call`, `pull_request_target`, or reusable-workflow `uses:` in `/home/duck/hard-disk/Development/Assignments/Paylink/.github/workflows/ci.yml:3-54`; the only `uses` are `actions/checkout@v7` and `actions/setup-node@v4` at `:29,32`.
- **No changed-file detection**: no `dorny/paths-filter`, `tj-actions/changed-files`, `git diff`, or Jest `--findRelatedTests` in any workflow/script. The idea appears only in prompt transcripts at `/home/duck/hard-disk/Development/Assignments/Paylink/prompts/opencode-docker.md:1214,1240,1256,1301,1342,1383` and log rows `/home/duck/hard-disk/Development/Assignments/Paylink/prompts/prompt-log.md:50`, `/home/duck/hard-disk/Development/Assignments/Paylink/prompts/tables/opencode-docker-table.md:8`.
- **No composite actions**: no `.github/actions/` directory on any discovered ref.
- **CI helper scripts:** `/home/duck/hard-disk/Development/Assignments/Paylink/scripts/verification/verify.sh:1-48` (local verification) and `/home/duck/hard-disk/Development/Assignments/Paylink/scripts/github/protect-main.sh:1-39` (branch protection via `gh`). These are the only files under `scripts/` on all refs.

## 5. Git refs and per-ref CI workflow state

From read-only `git status`, `git for-each-ref`, `git branch -avv`, `git log --all`, `git reflog --all`, `git fsck --no-reflogs`:

- Current branch: `ci/run-tests-on-change` at `df151c0`; no modified tracked files. Only untracked path: `/home/duck/hard-disk/Development/Assignments/Paylink/backend/test/integration/.gitkeep`.
- `main` and `origin/main`: `df151c0`. `ci/run-tests-on-change` was created from this same commit (reflog).
- `docs/prompts` and `origin/docs/prompts`: `01fd38e`, a divergent sibling commit (`docs(prompts): update prompt-log table format`).
- Local branches: `ci/run-tests-on-change`, `main`, `docs/prompts`. Remote refs: `origin/main`, `origin/docs/prompts`. No tags, no stash, no unreachable commits from `git fsck --no-reflogs`.
- Remote: `origin https://github.com/Ali-Wael-Hassan/Paylink.git`.
- Workflow history: initial `/home/duck/hard-disk/Development/Assignments/Paylink/.github/workflows/ci.yml` added in commit `589c6f0`; duplicate “bump actions/checkout from 4 to 7” commits `754e91a` (main line) and `8e38de4` (docs/prompts line). No other workflow file has ever been added in reachable history.
- Blob comparison:
  - Working tree / `main` / `origin/main` / `ci/run-tests-on-change`: `ci.yml` blob `b147fd1`, checkout `actions/checkout@v7` at `/home/duck/hard-disk/Development/Assignments/Paylink/.github/workflows/ci.yml:29`.
  - `docs/prompts` / `origin/docs/prompts`: blob `75fa34c`; identical file except checkout is `actions/checkout@v4` at the same line 29 (`git diff main docs/prompts -- .github scripts` shows only that one-line change). Job name `build`, triggers, and all other steps are identical.
    </subagent>

**Tool: websearch**

**Input:**

```json
{
  "query": "dorny/paths-filter latest version 2026 GitHub Actions marketplace"
}
```

## [Releases · dorny/paths-filter · GitHub](https://github.com/dorny/paths-filter/releases?after=v2.6.0)

Skip to content ## Navigation Menu

1. dorny
2. paths-filter

Repository navigation

- Code
- Issues 21 (21)
- Pull requests 15 (15)
- Actions
- Security and quality 1 (1)
- Insights
  More items # Releases: dorny/paths-filter
  Releases Tags

Release list

- v4.0.3
- v3.0.4
- v4.0.2
- v4.0.1
- v4.0.0
- v3.0.3
- v3.0.2
- v3.0.1
- v3.0.0
- v2.11.1
  Previous Next
  Jump to release \* v4.0.3
- v3.0.4
- v4.0.2
- v4.0.1
- v4.0.0
- v3.0.3
- v3.0.2
- v3.0.1
- v3.0.0
- v2.11.1
  Previous Next

v4.0.3

v4.0.3 Latest Marketplace
Latest
Marketplace
Compare
@dorny dorny released this 05 Aug 12:17
v4.0.3
ceb8a2b This commit was created on GitHub.com and signed with GitHub’s verified signature .
GPG key ID: B5690EEEBB952194
Verified
Learn about vigilant mode .

What's Changed

- Update Outputs in readme to account for the 'every' predicate-quantifier by @hintron in #247

...

- docs: add contents permission to PR example by @134130 in #248
- feat: add 'some-with-excludes' predicate quantifier by @arxeiss in #322
- Document safe handling of file list outputs in workflows by @dorny in #326

Security

- Escape multi-line filenames in list-files shell and csv output] by @ken-matsui and @tjswlsgg in github.com/advisories/GHSA-7hc6-8hq5-9q2m

New Contributors

...

v3.0.4

v3.0.4 Marketplace
Marketplace
Compare
@dorny dorny released this 05 Aug 12:11
v3.0.4
0e4a8c6 This commit was signed with the committer’s verified signature .
dorny Michal Dorner
GPG key ID: 1091F443C0583FEE
Verified
Learn about vigilant mode .

What's Changed

- Backporting fix for: Escape multi-line filenames in list-files shell and csv output
  Assets 2
  Loading

...

- @masaru-iritani
  masaru-iritani
  Assets 2
  Loading
  ❤️ 3 masaru-iritani, Orrison, and vprivat-ads reacted with heart emoji
  3 people reacted

v4.0.0

v4.0.0 Marketplace
Marketplace
Compare
@dorny dorny released this 12 Mar 22:26
v4.0.0
9d7afb8 This commit was signed with the committer’s verified signature .
dorny Michal Dorner
GPG key ID: 1091F443C0583FEE
Verified
Learn about vigilant mode .

What's Changed

...

- @petermetz
  petermetz
  Assets 2
  Loading
  🎉 2 93578237 and vittoriopolverino reacted with hooray emoji
  2 people reacted

v3.0.1

v3.0.1 Marketplace
Marketplace
Compare
@dorny dorny released this 15 Feb 08:23
v3.0.1
ebc4d7e This commit was signed with the committer’s verified signature .
dorny Michal Dorner
GPG key ID: 7325B8B59CA1B65C
Verified
Learn about vigilant mode .

What's Changed

...

v2.11.1

v2.11.1 Marketplace
Marketplace
Compare
@dorny dorny released this 12 Oct 20:37
v2.11.1
4512585 This commit was signed with the committer’s verified signature .
dorny Michal Dorner
GPG key ID: 7325B8B59CA1B65C
Verified
Learn about vigilant mode .

- Update @actions/core to v1.10.0 - Fixes warning about deprecated set-output
- Document need for pull-requests: read permission
- Updating to actions/checkout@v3
  Assets 2
  Loading
  🎉 2 eitsupi and PabloCollazoCollarte reacted with hooray emoji
  2 people reacted
  Previous 1 2 3 4 Next
  Previous Next

Footer

© 2026 GitHub, Inc.

Footer navigation

- Terms
- Privacy
- Security
- Status
- Community
- Docs
- Contact
- Manage cookies
- Do not share my personal information

## [Releases · dorny/paths-filter · GitHub](https://github.com/dorny/paths-filter/releases)

1. dorny
2. paths-filter

Repository navigation

- Code
- Issues 21 (21)
- Pull requests 18 (18)
- Actions
- Security and quality 1 (1)
- Insights
  More items
  Releases
  Tags

On this page

v4.0.3
v3.0.4
v4.0.2
v4.0.1
v4.0.0
v3.0.3
v3.0.2
v3.0.1
v3.0.0
v2.11.1
Collapse sidebar

Releases

v4.0.3

v4.0.3 Latest Marketplace
Latest
Marketplace
Compare
@dorny dorny released this 05 Aug 12:17
v4.0.3
ceb8a2b This commit was created on GitHub.com and signed with GitHub’s verified signature .
GPG key ID: B5690EEEBB952194
Verified
Learn about vigilant mode .

What's Changed

...

- docs: add contents permission to PR example by @134130 in #248
- feat: add 'some-with-excludes' predicate quantifier by @arxeiss in #322
- Document safe handling of file list outputs in workflows by @dorny in #326

Security

- Escape multi-line filenames in list-files shell and csv output] by @ken-matsui and @tjswlsgg in github.com/advisories/GHSA-7hc6-8hq5-9q2m

New Contributors

...

v3.0.4

v3.0.4 Marketplace
Marketplace
Compare
@dorny dorny released this 05 Aug 12:11
v3.0.4
0e4a8c6 This commit was signed with the committer’s verified signature .
dorny Michal Dorner
GPG key ID: 1091F443C0583FEE
Verified
Learn about vigilant mode .

What's Changed

- Backporting fix for: Escape multi-line filenames in list-files shell and csv output
  Assets 2
  Loading

...

- @petermetz
  petermetz
  Assets 2
  Loading
  🎉 2 93578237 and vittoriopolverino reacted with hooray emoji
  2 people reacted

v3.0.1

v3.0.1 Marketplace
Marketplace
Compare
@dorny dorny released this 15 Feb 08:23
v3.0.1
ebc4d7e This commit was signed with the committer’s verified signature .
dorny Michal Dorner
GPG key ID: 7325B8B59CA1B65C
Verified
Learn about vigilant mode .

What's Changed

...

v2.11.1

v2.11.1 Marketplace
Marketplace
Compare
@dorny dorny released this 12 Oct 20:37
v2.11.1
4512585 This commit was signed with the committer’s verified signature .
dorny Michal Dorner
GPG key ID: 7325B8B59CA1B65C
Verified
Learn about vigilant mode .

- Update @actions/core to v1.10.0 - Fixes warning about deprecated set-output
- Document need for pull-requests: read permission
- Updating to actions/checkout@v3
  Assets 2
  Loading
  🎉 2 eitsupi and PabloCollazoCollarte reacted with hooray emoji
  2 people reacted
  Previous 1 2 3 4 Next
  Previous Next

Footer

© 2026 GitHub, Inc.

Footer navigation

- Terms
- Privacy
- Security
- Status
- Community
- Docs
- Contact
- Manage cookies
- Do not share my personal information

## [Paths Changes Filter · Actions · GitHub Marketplace · GitHub](https://github.com/marketplace/actions/paths-changes-filter)

Skip to content ## Navigation Menu

1. Marketplace
2. Actions
3. Paths Changes Filter

Paths Changes Filter

Actions

About

Execute your workflow steps only if relevant files are modified
v4.0.3
Latest
By dorny
Star 3.4K (3.4K) You must be signed in to star a repository
Use latest version
Choose a version

Tags

2 (2)
continuous-integration utilities

Paths Changes Filter

GitHub Action that enables conditional execution of workflow steps and jobs, based on the files modified by pull request, on a feature branch, or by the recently pushed commits.
Run slow tasks like integration tests or deployments only for changed components. It saves time and resources, especially in monorepo setups. GitHub workflows built-in path filters don't allow this because they don't work on a level of individual jobs or steps.
Real world usage examples:

- sentry.io - backend.yml
- GoogleChrome/web.dev - lint-workflow.yml
- blog post Configuring python linting to be part of CI/CD using GitHub actions - py_linter.yml

Supported workflows

...

- Changes are detected against the current HEAD
- Untracked files are ignored

Example

- uses : dorny/paths-filter@v4
  id : changes
  with :
  filters : |
  src: - 'src/\*\*'

  # run only if some file in 'src' folder was changed

- if : steps.changes.outputs.src == 'true'
  run : ...
  For more scenarios see examples section.

Notes

...

- Paths expressions are now evaluated using picomatch library
  For more information, see CHANGELOG

Usage

- uses : dorny/paths-filter@v4
  with :
  # Defines filters applied to detected changed files.
  # Each filter has a name and a list of rules.
  # Rule is a glob expression - paths of all changed
  # files are matched against it.
  # Rule can optionally specify if the file
  # should be added, modified, or deleted.

...

Execute your workflow steps only if relevant files are modified

v4.0.3

Latest

By [dorny](github.com/dorny)

## Tags

2 (2)

[continuous-integration](github.com/marketplace?type=actions&category=continuous-integration) [utilities](github.com/marketplace?type=actions&category=utilities)

## [Contributors 29 (29)](github.com/dorny/paths-filter/graphs/contributors)

[@dorny](github.com/dorny) [@saschabratton](github.com/saschabratton) [@JJ](github.com/JJ) [@jsoref](github.com/jsoref) [@billyvg](github.com/billyvg) [@simllll](github.com/simllll) [@iamtodor](github.com/iamtodor) [@frouioui](github.com/frouioui) [@robdodson](github.com/robdodson) [@wardpeet](github.com/wardpeet) [@chenrui333](github.com/chenrui333) [@arxeiss](github.com/arxeiss) [@tun0](github.com/tun0)

[\+ 16 contributors](github.com/dorny/paths-filter/graphs/contributors)

## Resources

## [paths-filter/CHANGELOG.md at master · dorny/paths-filter · GitHub](https://github.com/dorny/paths-filter/blob/master/CHANGELOG.md)

dorny/paths-filter — CHANGELOG.md

- Page: GitHub code file
- URL: github.com/dorny/paths-filter/blob/master/CHANGELOG.md
- Repository: dorny/paths-filter
- Path: CHANGELOG.md
- Ref: master
- Lines: 136

Changelog

v4.0.3

- Document safe handling of file list outputs in workflows
- Escape multi-line filenames in list-files shell and csv output
- Add 'some-with-excludes' predicate quantifier
- Add contents permission to PR example
- Scope base-ignored warning to API path
- Update outputs in readme to account for the 'every' predicate-quantifier

v4.0.2

- Work around git dubious ownership errors in container jobs
- Use rev-parse instead of branch --show-current for older git compat
- Fix warning message

v4.0.1

- Support merge queue

v4.0.0

- Update action runtime to node24

v3.0.4

...

v2.1.0

- Support reusable paths blocks with yaml anchors

v2.0.0

- Added support for workflows triggered by push events
- Action and repository renamed to paths-filter - original name doesn't make sense anymore

v1.1.0

- Allows filters to be specified in own .yml file
- Adds alternative change detection using git fetch and git diff-index

v1.0.1

Updated dependencies - fixes github security alert

v1.0.0

First official release uploaded to marketplace.

## [GitHub - dorny/paths-filter: Conditionally run actions based on files modified by PR, feature branch or pushed commits · GitHub](https://github.com/dorny/paths-filter)

Published: 2020-05-20T00:00:00.000Z

dorny/paths-filter

- Page: GitHub repository
- URL: github.com/dorny/paths-filter
- Description: Conditionally run actions based on files modified by PR, feature branch or pushed commits - dorny/paths-filter
- License: MIT license
- Default branch: master
- Created: 2020-05-20T15:03:07.000Z
- Commits: 197

Top-level files

- .github/
- .vscode/
- tests/

...

Paths Changes Filter

GitHub Action that enables conditional execution of workflow steps and jobs, based on the files modified by pull request, on a feature branch, or by the recently pushed commits.
Run slow tasks like integration tests or deployments only for changed components. It saves time and resources, especially in monorepo setups. GitHub workflows built-in path filters don't allow this because they don't work on a level of individual jobs or steps.
Real world usage examples:

## [dorny/paths-filter - Workflow runs - GitHub](https://github.com/dorny/paths-filter/actions)

Published: 2026-11-17T00:00:00.000Z

All workflows

Workflows

Build
Copilot code review
Pull Request Verification

Management

Collapse sidebar

All workflows

Showing runs from all workflows
Filter workflow runs
Search

Workflow runs

41 workflow runs

Auto-refresh: 30s
Workflow Event Status Branch Actor
More items

-

Fall back to git diff when the API lists fewer files than the pull request changed (fixes #227)

requires action with the application:
Pull Request Verification #235: Pull request #335 synchronize by sotomayorlucas
sotomayorlucas:fix-3000-files-cap
Nov 17, 2026 Action required
More actions for workflow run 235

-

...

Fix fully qualified origin refs

requires action with the application:
Pull Request Verification #233: Pull request #334 opened by sameerihs
sameerihs:normalize-origin-refs
Nov 8, 2026 Action required
More actions for workflow run 233

-

fix: always fetch the base branch before searching for the merge base

requires action with the application:
Pull Request Verification #232: Pull request #333 opened by sarankumar1325
sarankumar1325:fix/refresh-stale-base-ref
Oct 30, 2026 Action required
More actions for workflow run 232

-

Treat Git file type changes as modified

failed:
Pull Request Verification #231: Pull request #332 opened by dajiaohuang
dajiaohuang:repostew/issue-330-typechange-complete-20261020
Oct 19, 2026 30d 1h 4m 5s
More actions for workflow run 231

-

fix: support SHA-256 Git repositories

failed:
Pull Request Verification #230: Pull request #331 opened by unfunco
unfunco:fix/sha256-support
Oct 11, 2026 30d 1h 4m 40s
More actions for workflow run 230

-

fix(deps): update picomatch for security vulnerabilities (#328)

completed successfully:
Build #85: Commit f3360c5 pushed by saschabratton
master
Sep 27, 2026 1m 40s
More actions for workflow run 85

-

fix(deps): update picomatch for security vulnerabilities

completed successfully:
Pull Request Verification #229: Pull request #328 synchronize by saschabratton
84m:main
Sep 27, 2026 1m 28s
More actions for workflow run 229

-

fix(deps): update picomatch for security vulnerabilities

failed:
Pull Request Verification #228: Pull request #328 opened by 84m
84m:main
Sep 25, 2026 2d 10h 19m 56s
More actions for workflow run 228

-

Document safe handling of file list outputs in workflows (#326)

completed successfully:
Build #84: Commit ef09b88 pushed by dorny
master
Aug 5, 2026 1m 34s
More actions for workflow run 84

-

Document safe handling of file list outputs in workflows

completed successfully:
Pull Request Verification #227: Pull request #326 opened by dorny
doc-use-env-field
Aug 5, 2026 1m 38s
More actions for workflow run 227

-

Merge commit from fork

completed successfully:
Build #83: Commit 44adc5b pushed by dorny
master
Aug 5, 2026 1m 3s
More actions for workflow run 83

-

fix: retry GitHub API requests on transient errors

completed successfully:
Pull Request Verification #226: Pull request #324 synchronize by saschabratton
retry-transient-errors
Aug 4, 2026 1m 37s
More actions for workflow run 226

-

...

completed successfully:
Pull Request Verification #217: Pull request #317 synchronize by saschabratton
fix/dubious-ownership-in-container
Jul 2, 2026 30s
More actions for workflow run 217

-

fix: work around git dubious ownership errors in container jobs

completed successfully:
Pull Request Verification #216: Pull request #317 opened by saschabratton
fix/dubious-ownership-in-container
Jul 2, 2026 1m 53s
More actions for workflow run 216
Previous 1 2 Next

Footer

© 2026 GitHub, Inc.

## [GitHub Actions monorepo CI: build only what changed](https://blog.danielepetrollo.com/en/github-actions-monorepo-ci)

Published: 2026-10-27T00:00:00.000Z

GitHub Actions monorepo CI: selective builds and GitOps releases

GitHub Actions monorepo CI that builds only the apps that changed: paths-filter and matrices, GHCR images and GitOps releases picked up by Argo CD.
DP
Daniele Petrollo
AI Architect & Cloud · 27 Oct 2026 · 13 min
About me ↗
In short

- One workflow that always runs: a changes job with dorny/paths-filter finds the touched apps, and a matrix tests and builds only those.
- Workflow paths filters leave required checks on "Pending": require a final always() job that fails when anything failed.
- Images tagged sha- , a separate Docker cache per app ( scope ); the release writes the tag to git with [skip ci] and Argo CD syncs through a webhook.
- !cancelled() && !failure() stops a skipped job from taking the release down with it.
  A GitHub Actions monorepo CI pipeline that only builds what changed rests on three pieces: a first job that works out which apps were touched, test and build jobs that run only for those apps (through a matrix), and a release job that writes the new image tags to git so Argo CD syncs the cluster. Workflow-level paths filters don't get you far in a monorepo with required checks: the filtering has to move inside the workflow, down to the job level.
  In this guide I build the pipeline step by step, with a complete workflow, and stop at the traps that cost the most time in a monorepo: required checks stuck on "Pending", skipped jobs dragging their dependants down with them, a Docker cache that one image overwrites for the next, and concurrent releases. Action versions are as of October 2026.

The example monorepo

...

Level one: workflow paths filters

The obvious approach is one workflow per app, each with its own filter:
on : push : branches : [ main ] paths : - 'apps/api/\*\*'
GitHub's documentation spells out the rules: the workflow runs if at least one changed file matches a paths pattern, and does not run if every file matches paths-ignore .

...

Level two: a job that works out what changed

The first job uses dorny/paths-filter (version 4 in October 2026) to match the changed files against one filter per app. Each filter produces a true or false output, and the changes output holds a JSON array with the names of every filter that matched at least one file:
jobs : changes : runs-on : ubuntu-latest permissions : contents : read pull-requests : read outputs : apps : ${{ steps.filter.outputs.changes }} steps : - uses : actions/checkout@v7 - uses : dorny/paths-filter@v4 id : filter with : filters : | web: - 'apps/web/**' - 'packages/ui/**' - 'pnpm-lock.yaml' api: - 'apps/api/**'
Two details matter. On pull requests the action reads the changed files from the GitHub API; on a push to the main branch it compares against the last commit before the push, so you need the checkout. And the filter names match the folders under apps/ , so the changes output becomes the list of apps to test and build as is.
Watch out for negations. By default the rules in a filter are OR'ed, and a rule like !packages/kernel/** is true for every file that is not in that folder, so the filter ends up true almost every time. I fell into exactly that and wrote it up in dorny/paths-filter always true: the negation that rebuilt my whole CI ; the fix is to list the folders that matter in positive form, or to use predicate-quantifier: 'some-with-excludes' .

## [dorny/paths-filter@v4: inputs, outputs and examples | Passing Build](https://passingbuild.com/actions/dorny-paths-filter)

3. dorny/paths-filter

dorny/paths-filter @v4

Execute your workflow steps only if relevant files are modified.
At a glance
Latest major v4
Repository dorny/paths-filter
Inputs 8 (1 required)
Outputs 1
Runs using node24
License MIT
Last checked Nov 17, 2026
Inputs and outputs come straight from the action's official action.yml . See our editorial standards .

Usage

- uses : dorny/paths-filter@v4

Inputs

- Name | Required | Default | Description
- token | No | ${{ github.token }} | GitHub Access Token
- working-directory | No | none | Relative path under $GITHUB_WORKSPACE where the repository was checked out.
- ref | No | none | Git reference (e.g. branch name) from which the changes will be detected. This option is ignored if action is triggered by pull_request event.
- base | No | none | Git reference (e.g. branch name) against which the changes will be detected. Defaults to repository default branch (e.g. master). If it references same branch it was pushed to, changes are detected against the most recent commit before the push. This option is ignored if action is triggered by pull_request event.
- filters | Yes | none | Path to the configuration file or YAML string with filters definition

...

Outputs

- Name | Description
- changes | JSON array with names of all filters matching any of changed files
  Read an output with ${{ steps.<step-id>.outputs.<name> }} ; the step needs an id .

Examples

Run jobs only for changed folders

In a monorepo, expose which areas changed and gate later steps on the outputs.
name : Example on : push : branches : [ main ] permissions : contents : read pull-requests : read jobs : example : runs-on : ubuntu-latest steps : - uses : actions/checkout@v7 - name : Paths Changes Filter id : changes uses : dorny/paths-filter@v4 with : filters : | backend: - 'backend/**' frontend: - 'frontend/**' - run : | echo "backend changed: ${{ steps.changes.outputs.backend }}"
Each example passed actionlint (syntax, expressions and the inputs it knows for this action).

## [GitHub Actions cache, paths-filter, and reusing results | Cutset](https://cutset.dev/github-actions-cache-vs-reusing-results)

Published: 2026-11-14T00:00:00.000Z

Path filters: paths and dorny/paths-filter

The built-in filter runs a whole workflow only when a changed file matches:
on:
pull_request:
paths: - '\*\*.go' - 'go.mod' - 'go.sum' - '.github/workflows/test.yml'

- Use paths or paths-ignore for an event, not both; in paths , !pattern excludes.
- Pull requests use a three-dot diff against their base, pushes a two-dot diff.
- If the diff has more than 3,000 files and your matches aren't in the first 3,000, the workflow doesn't run.
  The required check trap. A workflow skipped by a path, branch, or commit message filter leaves its checks Pending, so a pull request that requires them shows Waiting for status to be reported and can't merge.
  Run the workflow every time and skip jobs inside it. dorny/paths-filter sets an output per filter, and a job skipped by its if reports Success. But a job whose needs failed is skipped too, which may not block the merge, so require a final job that runs always() and fails if anything before it failed:
  on:
  pull_request:
  permissions:
  contents: read
  jobs:
  changes:
  runs-on: ubuntu-latest
  permissions:
  pull-requests: read
  outputs:
  go: ${{ steps.filter.outputs.go }}
  steps: - uses: dorny/paths-filter@v4
  id: filter
  with:
  filters: |
  go: - '\*_/_.go' - 'go.mod' - 'go.sum'
  test:
  needs: changes
  if: ${{ needs.changes.outputs.go == 'true' }}
  runs-on: ubuntu-latest
  steps:

...

Yes. A run can restore caches from its own branch, the default branch, and a pull request's base branch. A cache saved by a pull_request run belongs to the merge ref, so run the workflow on push to main too.

Why is my required check stuck at Waiting for status to be reported?

A workflow skipped by a paths, branches, or commit message filter never reports, so its required checks stay Pending. Filter jobs inside the workflow instead, with dorny/paths-filter and a final gate job as the required check.

...

Sources

Each tool's behavior is from its own documentation or source, checked November 14, 2026. Every YAML example passes actionlint.

1. GitHub Docs: Dependency caching reference
2. actions/cache: README and examples (v6)
3. actions/setup-go: Caching dependency files and build outputs (v7)
4. actions/setup-go source: cache-save.ts
5. actions/setup-node: Caching global packages data (v7)
6. GitHub Docs: Workflow syntax, on.<push|pull_request>.paths
7. GitHub Docs: Troubleshooting required status checks
8. dorny/paths-filter: README (v4)
9. Nx: Run only tasks affected by a PR
10. nrwl/nx-set-shas: README (v5)
11. Turborepo: turbo run --affected
12. pnpm: Filtering, --filter "...[]"

## [Speed up GitHub Actions by running less — runners.io](https://www.runners.io/blog/speed-up-github-actions-by-running-less)

Published: 2026-10-26T00:00:00.000Z

The usual way to do that is a gate. Keep the workflow free of paths: so it always starts, decide inside it which jobs are worth running, and make one final job the only required check. The same table explains the two details that make the gate work. A job skipped by a conditional reports success, so skipping is safe. But a job that depends on a failed job is itself skipped and may not block the merge, so the gate needs always() and has to read its dependencies’ results itself, which is what the loop below does.
The changes job below uses dorny/paths-filter , a widely used third-party action. On a pull request it lists the changed files through the API, which is why it asks for pull-requests: read . In your own repository, pin it to a full commit SHA rather than the v4 tag. Include .github/workflows/\*\* in the filter, so that a change to the pipeline itself is tested by the pipeline.
name: ci on : pull_request: merge_group: push: branches: [ main ]

permissions: contents: read concurrency: group: ${{ github.workflow }} - ${{ github.ref }} cancel-in-progress: ${{ github.event_name == 'pull_request' }} jobs: changes: runs-on: ubuntu-latest timeout-minutes: 5 permissions: contents: read pull-requests: read outputs: code: ${{ steps.filter.outputs.code }} steps: - uses: actions/checkout@v7 - uses: dorny/paths-filter@v4 id: filter with: filters: | code: - 'src/**' - 'package\*.json' - '.github/workflows/**' test: needs: changes if: needs.changes.outputs.code == 'true' runs-on: ubuntu-latest timeout-minutes: 15 steps: - uses: actions/checkout@v7 - uses: actions/setup-node@v7 with: node-version: lts/\* cache: npm

...

To find which workflows use the minutes before you cut any, see which workflows use the most minutes , and to watch run time and queue time after you do, see tracking CI metrics in GitHub Actions .

Sources

- Control the concurrency of workflows and jobs (docs.github.com)
- Troubleshooting required status checks (docs.github.com)
- Workflow syntax for GitHub Actions (docs.github.com)
- Events that trigger workflows (docs.github.com)
- dorny/paths-filter (github.com)
- Actions runner pricing (docs.github.com)
- Jest CLI options (jestjs.io)
- Sharding (Playwright) (playwright.dev)
- Actions steps can now be run in parallel (GitHub changelog, 25 June 2026) (github.blog)
- actions/runner releases (github.com)

---

## Assistant

_Thinking:_

Need maybe check actions/setup-node latest v? Search says actions/setup-node@v7 in 2026. Current v4 but "Use maintained versions" maybe bump to v7? Need fact. Could websearch. But decision maybe ask about scope of version bumps. Need decide design tree rounds.

Let's map decisions and dependencies:

Root: overall approach to conditional checks and branch protection.
A. Detection mechanism (dorny/paths-filter v4 vs native paths vs custom). This influences B and C somewhat.
B. Job topology / required check:

- single `build` job with conditional steps (preserve required check name exactly)
- multiple check jobs + always-run `ci` gate required check (rename required check)
- multiple jobs all required with some forced-always stub jobs (less desirable)
  Depends on A? Not strictly, but depends on preference for branch protection changes. Can ask in parallel with A maybe.
  C. Scope of "verification checks"/Docker behavior: current CI doesn't run verify.sh or Docker. Need clarify: should CI add a Docker verification job that runs verify.sh when Docker-related files change? Or "preserve" means don't remove existing local script behavior; maybe no CI Docker job. This is key fact: CI currently doesn't do Docker verification. Since user context says "current workflow runs linting, building, tests, and verification checks" maybe they conflate format check as verification; but "Preserve Docker-based verification behavior" suggests Docker verification should be in CI. Need ask. This is independent of A/B? It affects job list and patterns. Could ask in round 1.
  D. Granularity of file patterns: backend source only vs per app/subsystem? Need decide patterns. "Run only relevant checks when their corresponding files change": checks are format/lint/build/test/verify. Likely all backend source changes trigger all app checks because scripts operate on whole backend. Could consider per-app build/test only changed apps, but scripts currently build all apps and format check covers all. Simpler: one `backend` filter triggering all. But requirement "list of file patterns associated with each CI job" implies separate filters per job maybe: lint, build, test, verify. Need decide whether checks are split by job or kept inside one job with step-level conditions. Need user preference.

E. Shared files: package.json, lockfile, configs, workflow file, verify.sh, docker files. Need ensure trigger necessary checks. Need decide whether docs-only excludes prompts? The repo has docs/ and prompts/ (prompt transcripts) — are prompts considered docs? Need ask? Fact: docs only should not trigger app checks. `prompts/` are documentation/transcripts, likely treat as docs. Need ask maybe. Also root README, .github md files. Could decide by convention; but user should confirm. This is a decision, but can bundle with pattern mapping question.

F. Push events behavior: current workflow runs on all pushes; with paths-filter on push it compares to previous commit on same branch? Actually dorny docs: on push to default branch, compares against commit before push; on push to non-default branch? README: for push event, changes are detected against the last commit before the push (if base is same branch). Need verify baseline behavior on feature branch push. Need fact: "Supported workflows" from docs. Could fetch README to confirm. But decision maybe: on push, should checks run on every push regardless of changes (because no meaningful base for force pushes), or use paths-filter too? Constraint "workflow works for both pull_request and push events" likely means detect changes on both. Need ask: on push to any branch, use paths-filter against previous commit; or restrict push to main and always run full checks there? Need decide. This is a decision independent? Depends on A maybe; but can ask with A.

G. Version bumps: actions/checkout@v7 already; setup-node@v4 → v7? Need fact on maintained v4 vs v7. Search. Could ask if bumping setup-node allowed. Probably yes "Use maintained versions" means bump. Need confirm latest versions. Websearch.

H. Docs changes required status checks: docs-only PR with conditional jobs skipped — gate job should pass. Need confirm desired outcome: docs-only PR should be mergeable with `build`/`ci` check green (success), not pending. That's implied. Need ask about required check naming: keep `build` as required (no branch protection change) vs rename to `ci` (requires branch protection script/doc update). This is important and maybe overlaps B.

I. Docker verification: if adding job running verify.sh, it duplicates format/lint/build/test steps within script. "Avoid duplicating workflow logic" could mean don't call verify.sh if separate jobs already do those, or run verify.sh once as the verification job and use its results? Need ask. Options:

1.  Add `verify` job that runs `./scripts/verification/verify.sh` (via docker compose) only when Docker-related files change. It re-runs format/lint/build/test internally, duplicating logic. To avoid duplication, maybe run only Docker-specific part of verify.sh? Could refactor script into `verify:code` and `verify:docker`? But that modifies script. Constraint "Preserve Docker-based verification behavior" maybe keep script unchanged, call it in CI. Need ask whether refactor allowed. Alternatively don't run Docker in CI at all; preserve local script. Need clarify.

J. Detection action permissions: dorny on PR needs `pull-requests: read` permission. Current top-level `contents: read`; need add job-level permission for changes job. That's implementation detail, no question.

K. Anchors/reusable logic: avoid duplicating checkout/setup/npm ci across jobs. Options: composite action `.github/actions/setup-backend/action.yml` or rely on job-level steps duplicated (small). Could ask if adding composite action acceptable. Or use one job with conditional steps. Need decide.

Let's formulate Round 1 frontier questions (independent):
Q1: Detection mechanism — dorny/paths-filter v4 (recommended) vs custom git diff vs built-in workflow `paths`.
Q2: Required status check / job topology — keep single required `build` check with conditional steps (recommended if minimizing branch protection changes) vs split jobs with always-on `ci` gate (requires updating required check). Hmm which to recommend? The task explicitly says "List of file patterns associated with each CI job" and "run only relevant checks when their corresponding files change." If we keep single job with conditional steps, we still have one CI job. But maybe expected multiple jobs. The phrase "each CI job" could be generic. The branch protection constraint strongly favors single `build` job. But Docker job? If docs-only, Docker job skipped; if required checks only `build`, fine. If we split, need gate. Which is better? Let's reason.

Requirement "Run only the relevant checks when their corresponding files change." With single job, all steps skipped except relevant ones — still runs job (checkout, setup, npm ci) even docs-only can skip everything after changes detection. But job `build` still reports success. That satisfies. "Avoid duplicating workflow logic" strongly favors single job with conditional steps. "Keep required CI status checks compatible" strongly favors keeping `build`. "Preserve Docker-based verification behavior" could be an extra job, but then required check `build` wouldn't cover Docker failures unless `build` depends on verify, which would require always-run gate. Could incorporate Docker verification as conditional step inside `build` too, preserving single required check. But running Docker compose smoke test in same job as build may be heavy but fine. Hmm.

Alternative: single `build` job with steps:

- changes detection (dorny) outputs code, docker, docs, ci
- setup steps always run? Actually setup only needed if any check. Could put `if: needs.changes.outputs.code == 'true' || ...` on setup steps. But steps within same job can't use `needs.changes` if changes detection is a step in same job; use `steps.filter.outputs...`. Then each check step conditional. Docker verify step conditional on docker filter. Required `build` always reports success/failure. Docs-only: filter step runs, all others skip; job green. Branch protection unchanged. This is elegant. But "list of patterns associated with each CI job" would be "one job, patterns per step" — we can explain. Is that acceptable? User asks output #3 "List of file patterns associated with each CI job." Could interpret as per job, not step. If only one job, list patterns per check/step. Might be okay but perhaps they expect granular jobs. Need ask.

Maybe recommend split jobs + gate because task likely from an assignment expecting path-filtered jobs and branch protection compatibility via a final gate. The context says "current workflow runs linting, building, tests, and verification checks" and "Update ... to run jobs conditionally based on files changed" — explicitly jobs. And output asks "List of file patterns associated with each CI job." So they want multiple jobs. "Keep required CI status checks compatible with branch protection" means we need a gate job. The branch protection script currently requires `build`; we'd update to require `ci` gate. That's an explicit requested output (#4). If we keep single `build`, answer to #4 is "no changes needed" — plausible but less interesting. However they explicitly ask "Any required changes to branch protection or required status checks" — could be "none". Hmm.

Let's not assume; ask. Recommend split jobs with gate? Let's weigh constraints:

- "Avoid duplicating workflow logic" — split jobs duplicate checkout/setup/npm ci. Can avoid with composite action or reusable workflow. Adding composite action is extra file but clean. Or use a single `build` job with steps.
- "Preserve Docker-based verification behavior" — if we add Docker job, it should call existing verify.sh; that duplicates code checks. Could split verify.sh into docker-only mode. Maybe need refactor script.
- "Use maintained versions" — bump setup-node.

Maybe best design:
jobs:
changes (always runs) → outputs: backend, docker, docs, ci
code-quality (needs changes, if backend) → checkout/setup/npm ci/prisma generate/format/lint
build (needs changes, if backend) → checkout/setup/npm ci/prisma generate/build
test (needs changes, if backend or docker?) → checkout/setup/npm ci/prisma generate/test
verify (needs changes, if docker) → checkout/setup-node/docker compose config/smoke test (maybe run verify.sh? but duplicates)
ci (needs [changes, code-quality, build, test, verify], if always()) → gate checks all results, fails on failure/cancelled, success on skipped.

Required check `ci`. Need update protect-main.sh and docs.

But "Changes to application source code must trigger relevant tests, linting, and build checks" — with separate jobs all gated by backend filter, yes.
"Changes to documentation only should not trigger unnecessary application checks" — all jobs skipped, gate green.
"Shared files trigger necessary checks" — include package.json, lock, configs, workflow, verify.sh, docker files in relevant filters.

Could reduce duplication with composite action `.github/actions/setup-backend/action.yml` doing checkout, setup-node, npm ci, prisma generate. Then each job uses it. That's extra file. Or use YAML anchors for steps? GitHub Actions supports anchors since 2025 maybe, but composite action is more standard.

Need ask user about this topology. Round 1 Q2.

Q3: Docker verification scope — what does "preserve Docker-based verification behavior" mean given CI currently doesn't run Docker? Options:
a) Add a Docker/verify job that runs `./scripts/verification/verify.sh` when Docker or code changes; script unchanged (it re-runs format/lint/build/test + compose smoke test). Recommended? Maybe no, duplication.
b) Add Docker validation job that runs only compose config + smoke test using existing script's Docker section (requires refactoring verify.sh into modes or new script). Recommended if want no duplication.
c) Do not add Docker to CI; keep verify.sh local-only and just ensure workflow changes don't break it. Recommended if "preserve" means don't change local script.
Need ask. This affects required patterns and duplication.

Q4: Pattern granularity — should backend source trigger all backend checks (single `backend` filter) or per-app/per-check filters (e.g. core-service, biller hub, reconciliation, tests, lint config)? Recommended: single `backend` filter for all code checks (since npm scripts operate repo-wide), plus separate `docker`, `ci`, `docs` filters. But if multiple jobs, they can all use same backend output. Could ask. Depends on Q2? Not strictly; can ask now. But maybe if Q2 chooses single job, pattern list changes. Still okay to ask in round 1? The skill says don't ask questions whose answer depends on another open question. Pattern granularity depends somewhat on topology (jobs vs steps) but we can word it independent: "Which areas should be distinguished by change detection?" regardless of job/step. That's independent. Good.

Q5: Push behavior — on `push` to non-default branches, should path detection apply (compare to previous commit) or should all checks always run? Recommended: apply detection on both PR and push as constraint says; on push to main compare to previous commit. Could ask now. Depends on Q1? If Q1 chooses built-in paths, push behavior different. But we can assume recommended Q1 and ask; if Q1 answered differently, revisit. Hmm skill says dependent questions wait. Push behavior depends on detection mechanism. But we can ask it as "assuming job-level detection" — that's guessing. Better wait until Q1 answered. But maybe can ask Q5 as independent: "Should push events run the same filtered behavior as PRs, or run full checks?" This is a policy decision independent of mechanism. Good.

Q6: Docs/prompts classification — treat `prompts/**` as docs-only? Recommended yes. Independent.

Q7: Version bumps — bump `actions/setup-node` to maintained v7 and pin others? Need fact on latest setup-node. Let's search web quickly.

**Tool: websearch**

**Input:**

```json
{
  "query": "actions/setup-node latest major version 2026 v7 GitHub Actions"
}
```

## [GitHub - actions/setup-node: Set up your GitHub Actions workflow with a specific version of node.js · GitHub](https://github.com/actions/setup-node)

This action provides the following functionality for GitHub Actions users:

- Optionally downloading and caching distribution of the requested Node.js version, and adding it to the PATH
- Optionally caching npm/yarn/pnpm dependencies
- Registering problem matchers for error output
- Configuring authentication for GPR or npm

## What's new in V7

- Migrated action internals to ESM for compatibility with latest `@actions/*` packages. No changes to action inputs, outputs, or behavior.

### Breaking change

- The dummy `NODE_AUTH_TOKEN` fallback has been removed, as it could unintentionally affect the generated `.npmrc` with a non-functional token. With this change, if `registry-url` is set without `NODE_AUTH_TOKEN` , legacy Yarn Classic (1.x) and older Node/npm versions may fail, and pnpm may warn. npm Trusted Publishing (OIDC) is not affected, since it does not use `NODE_AUTH_TOKEN` .

## Breaking changes in V6

...

## Breaking changes in V5

- Enabled caching by default with package manager detection if no cache input is provided.

  > For workflows with elevated privileges or access to sensitive information, we recommend disabling automatic caching by setting `package-manager-cache: false` when caching is not needed for secure operation.

- Upgraded action from node20 to node24.

  > Make sure your runner is on version v2.327.1 or later to ensure compatibility with this release. [See Release Notes](github.com/actions/runner/releases/tag/v2.327.1)

For more details, see the full release notes on the [releases page](github.com/actions/setup-node/releases)

## Usage

See [action.yml](github.com/actions/setup-node/blob/main/action.yml)

```yaml
- uses: actions/setup-node@v7
  with:
    # Version Spec of the version to use in SemVer notation.
    # It also admits such aliases as lts/*, latest, nightly and canary builds
    # Examples: 12.x, 10.15.1, >=10.15.0, lts/Hydrogen, 16-nightly, latest, node
    node-version: ""

    # File containing the version Spec of the version to use.  Examples: package.json, mise.toml, .nvmrc, .node-version, .tool-versions.
    # If node-version and node-version-file are both provided the action will use version from node-version.
    node-version-file: ""

    # Set this option if you want the action to check for the latest available version
    # that satisfies the version spec.
    # It will only get affect for lts Nodejs versions (12.x, >=10.15.0, lts/Hydrogen).
    # Default: false
    check-latest: false
```

...

### Supported version syntax

The `node-version` input supports the Semantic Versioning Specification, for more detailed examples please refer to [the semver package documentation](github.com/npm/node-semver) .

Examples:

- Major versions: `22` , `24`
- More specific versions: `20.19` , `22.17.1` , `24.8.0`
- NVM LTS syntax: `lts/iron` , `lts/jod` , `lts/*` , `lts/-n`
- Latest release: `*` or `latest` / `current` / `node`

## [actions/setup-node: Version Files, Auto Cache and Publishing](https://latchkey.dev/learn/actions/setup-node)

Published: 2026-11-12T00:00:00.000Z

GitHub Actions guides

Official actions

- actions/checkout
- actions/create-github-app-token
- actions/github-script
- actions/setup-node
- actions/setup-python
- actions/upload-artifact

Toolchains and caches

Cloud and containers

Releases and reports

Repository automation

Tools

Learn / GitHub Actions guides / actions/setup-node

actions/setup-node: version files, the cache that turns itself on, and publishing

By Kaveh Alemi · Latchkey
actions/setup-node installs a Node.js version, puts it on PATH, can restore your package manager's global cache, and can write an .npmrc for publishing. Since v6 it caches npm on its own when package.json names npm as the package manager, and since v7 (v7.1.0 is current) it no longer exports a placeholder NODE_AUTH_TOKEN when you set registry-url .
Most workflows carry a setup-node step copied from somewhere else, with a cache: npm line nobody has checked. Then a major version lands and something shifts: caching turns itself on, a pnpm project fails before pnpm is installed, or an OIDC publish breaks on a token nobody set.
Two of those shifts came from caching, whose rules moved twice in two months between v5 and v6, and one from publishing, where v7 stopped exporting a placeholder token. If your workflow predates v6, read the caching section before you bump the pin.
Whether setup-node v7 caches at all, and the key it uses when it does. Exact match only, saved only when the job succeeds.

...

- v5.0.0 | 2025-09-04 | Runtime moved to node24; caching on by default when packageManager is set | Runner v2.327.1 or later on self-hosted machines
- v6.0.0 | 2025-10-14 | Automatic caching limited to npm; always-auth input removed | Add cache: pnpm or cache: yarn explicitly; delete always-auth
- v7.0.0 | 2026-07-14 | Placeholder NODE_AUTH_TOKEN removed; cache-primary-key and cache-matched-key outputs; ESM internals | Set NODE_AUTH_TOKEN yourself where a registry needs it
- v7.1.0 | 2026-10-08 | mise.toml support; absolute node-version-file paths; version validation and manifest fetch retry | Nothing
  From the actions/setup-node release notes and the README "What's new in V7" and "Breaking changes" sections, read 2026-11-12.

registry-url, NODE_AUTH_TOKEN and publishing

action.yml says registry-url writes a project-level .npmrc . The v7.1.0 source writes it to $RUNNER_TEMP/.npmrc and exports NPM_CONFIG_USERCONFIG pointing at it, so your repository's own .npmrc is left alone.

## [Setup Node.js environment · Actions · GitHub Marketplace · GitHub](https://github.com/marketplace/actions/setup-node-js-environment)

1. [Marketplace](github.com/marketplace)
2. [Actions](github.com/marketplace?type=actions)
3. Setup Node.js environment

# Setup Node.js environment

Actions

## About

Setup a Node.js environment by adding problem matchers and optionally downloading and adding it to the PATH

v7.1.0

Latest

By [actions](github.com/actions)

[Star 5K (5K)](github.com/login?return_to=%2Fmarketplace%2Factions%2Fsetup-node-js-environment) You must be signed in to star a repository

Use latest version

Choose a version

## Tags

1 (1)

[utilities](github.com/marketplace?type=actions&category=utilities)

...

## Usage

See [action.yml](github.com/actions/setup-node/blob/main/action.yml)

```
- uses : actions/setup-node@v7
  with :
    #  Version Spec of the version to use in SemVer notation.
    #  It also admits such aliases as lts/*, latest, nightly and canary builds
    #  Examples: 12.x, 10.15.1, >=10.15.0, lts/Hydrogen, 16-nightly, latest, node
    node-version : ' '

    #  File containing the version Spec of the version to use.  Examples: package.json, mise.toml, .nvmrc, .node-version, .tool-versions.
    #  If node-version and node-version-file are both provided the action will use version from node-version.
    node-version-file : ' '

    #  Set this option if you want the action to check for the latest available version
    #  that satisfies the version spec.
    #  It will only get affect for lts Nodejs versions (12.x, >=10.15.0, lts/Hydrogen).
    #  Default: false
    check-latest : false
```

...

**Basic:**

```
steps :
- uses : actions/checkout@v7
- uses : actions/setup-node@v7
  with :
    node-version : 24
    package-manager-cache : false #  Disable automatic npm caching if not required
- run : npm ci
- run : npm test
```

...

To get a higher rate limit, you can [generate a personal access token on github.com](github.com/settings/tokens/new) and pass it as the `token` input for the action:

```
uses : actions/setup-node@v7
 with :
  token : ${{ secrets.GH_DOTCOM_TOKEN }}
  node-version : 24
  package-manager-cache : false #  Disable automatic npm caching if not required
```

...

## Resources

- [Open an issue 42 (42)](github.com/actions/setup-node/issues)
- [Pull requests 44 (44)](github.com/actions/setup-node/pulls)
- [View source code](github.com/actions/setup-node)
- [Security policy](github.com/actions/setup-node)
- [Report abuse](github.com/contact/report-abuse?report=Setup+Node.js+environment+%28GitHub+Action%29)

## About

Setup a Node.js environment by adding problem matchers and optionally downloading and adding it to the PATH

v7.1.0

Latest

By [actions](github.com/actions)

## Verified

GitHub has manually verified the creator of the action as an official partner organization. For more info see [About badges in GitHub Marketplace](docs.github.com/en/actions/sharing-automations/creating-actions/publishing-actions-in-github-marketplace) .

## Tags

1 (1)

## [actions/setup-node@v7: inputs, outputs and examples | Passing Build](https://passingbuild.com/actions/actions-setup-node)

Passing Build
Articles Topics Actions Templates About

1. Home
2. Actions
3. actions/setup-node

actions/setup-node @v7

Setup a Node.js environment by adding problem matchers and optionally downloading and adding it to the PATH.
At a glance
Latest major v7
Repository actions/setup-node
Inputs 12 (0 required)
Outputs 4
Runs using node24
License MIT
Last checked Nov 17, 2026
Inputs and outputs come straight from the action's official action.yml . See our editorial standards .

Usage

- uses : actions/setup-node@v7

Inputs

- Name | Required | Default | Description
- node-version | No | none | Version Spec of the version to use. Examples: 12.x, 10.15.1, >=10.15.0.
- node-version-file | No | none | File containing the version Spec of the version to use. Examples: package.json, .nvmrc, .node-version, .tool-versions, mise.toml.
- architecture | No | none | Target architecture for Node to use. Examples: x86, x64. Will use system architecture by default.
- check-latest | No | false | Set this option if you want the action to check for the latest available version that satisfies the version spec.
- registry-url | No | none | Optional registry to set up for auth. Will set the registry in a project level .npmrc and .yarnrc file, and set up auth to read in from env.NODE_AUTH_TOKEN.
- scope | No | none | Optional scope for authenticating against scoped registries. Will fall back to the repository owner when using the GitHub Packages registry (npm.pkg.github.com/).
- token | No | ${{ github.server_url == 'github.com' && github.token |  | '' }} | Used to pull node distributions from node-versions. Since there's a default, this is typically not supplied by the user. When running this action on github.com, the default value is sufficient. When running on GHES, you can pass a personal access token for github.com if you are experiencing rate limiting.

...

- Name | Description
- cache-hit | A boolean value to indicate if a cache was hit.
- cache-primary-key | The key used to restore and save the cache.
- cache-matched-key | The key of the cache that was restored. Empty when no cache is found.
- node-version | The installed node version.
  Read an output with ${{ steps.<step-id>.outputs.<name> }} ; the step needs an id .

Examples

Node with the npm cache

The usual CI start: a pinned Node major plus the package-manager cache.
name : Example on : push : branches : [ main ] permissions : contents : read jobs : example : runs-on : ubuntu-latest steps : - uses : actions/checkout@v7 - name : Setup Node.js environment uses : actions/setup-node@v7 with : node-version : 22 cache : npm - run : npm ci - run : npm test

Read the version from .nvmrc and publish to npm

## [GitHub Actions setup-node v6 (2026): Version Matrix & Caching](https://techearl.com/nodejs-github-actions-setup-node)

Published: 2026-05-30T00:00:00.000Z

TechEarl
Home
Topics
Cheat Sheets
⌘K
Home JavaScript Node.js in GitHub Actions: setup-node and the Version Matrix

Node.js in GitHub Actions: setup-node and the Version Matrix

How to configure GitHub Actions setup-node properly: the minimal workflow, dependency caching, a version matrix across LTS lines, reading .nvmrc so CI matches local dev, private registry auth, and the version-drift and cache mistakes that bite in real pipelines.
Ishan Karunaratne · May 30, 2026 · ⏱️ 13 min read · Updated Sep 21, 2026
Share this Copied
Use actions/setup-node@v7 to select a Node.js version in GitHub Actions. Set node-version or node-version-file , check out the repository before restoring dependencies, and use cache: npm with a committed lockfile. The action selects the runtime and restores the package manager's cache; npm ci still installs the dependencies.
The examples below use Node 24, Active LTS on 21 September 2026. Keep your CI version aligned with the project's supported runtime and test changes before deployment.
Jump to:

- Which actions/setup-node version is current?
- The minimal setup-node workflow
- Why you must pin the Node version
- Enable dependency caching (the biggest speedup)
- The version matrix across LTS lines
- Reading .nvmrc so CI matches local dev
- yarn and pnpm instead of npm
- Private registries and auth tokens
- setup-node inputs reference
- Common mistakes
- FAQ

Which actions/setup-node version is current?

The official setup-node documentation uses v7 as of 21 September 2026. Its internal Node runtime is separate from the version you select for your application. Self-hosted runners need a compatible runner version; the action documents v2.327.1 or later for its Node 24 runtime.
V7 changes the action internals to ESM and removes the dummy NODE_AUTH_TOKEN fallback. Supply a real token when your registry requires authentication. Do not add registry-url to a public install unless you need that configuration.
The examples use major action tags for readability. A tag such as @v7 receives updates within that major; a reviewed full commit SHA fixes the action to one revision and needs an explicit update process. The release notes explain migration changes.

The minimal setup-node workflow

## [actions/setup-node v7.1.0 on GitHub](https://newreleases.io/project/github/actions/setup-node/release/v7.1.0)

Published: 2026-10-08T00:00:00.000Z

Pricing Log in Sign up

github actions/ setup-node v7.1.0

on GitHub
one month ago

What's Changed

Enhancements:

- Add support for mise.toml file by @gperdomor in #1421
- Support absolute paths in node-version-file by @v-mahabaleshwars in #1633

Bug fixes:

- Add Node version validation and manifest fetch retry by @v-jitenderpalsingh in #1580

Documentation updates:

- README.md: bump actions/checkout to latest version 7 by @deining in #1578
- docs: add V7 ESM migration and NODE_AUTH_TOKEN behavior change by @v-gowridurgad in #1593
- Fixed cache recommendation syntax by @SubJunk in #1603

Dependency updates:

- Update workflow pins and migrate Node matrices to modern versions by @v-HarithaVattikuti in #1583
- Upgrade @actions/cache to 6.2.0 by @philip-gai in #1584
- Pin @types/node to v24 by @v-priyagupta108 in #1585
- Override brace-expansion to 5.0.8 by @v-priyagupta108 with @Copilot in #1599
- Upgrade actions/checkout from 7.0.0 to 7.0.1 by @dependabot in #1598
- Upgrade prettier from 3.8.4 to 3.9.6 by @dependabot in #1590
- Upgrade @vercel/ncc from 0.44.0 to 0.45.0 by @dependabot in #1610
- Upgrade pnpm/action-setup from 6.0.9 to 6.0.10 by @dependabot in #1602
- Upgrade baseline-browser-mapping from 2.10.38 to 2.11.22 by @dependabot in #1629
- Upgrade @types/semver from 7.7.1 to 7.8.0 by @dependabot in #1616
- Upgrade @typescript-eslint/parser from 8.62.0 to 8.70.0 by @dependabot in #1615
- Upgrade pnpm/action-setup from 6.0.10 to 6.1.0 by @dependabot in #1631
- Upgrade jest-each from 30.4.1 to 30.5.2 by @dependabot in #1636
- Upgrade eslint-plugin-n from 18.1.0 to 18.3.0 by @dependabot in #1638
- Update dependencies and add license files by @v-HarithaVattikuti in #1642
- Upgrade eslint from 10.5.0 to 10.11.0 and package.json from 7.0.0 to 7.1.0 by @dependabot in #1635

## [How to Write GitHub Actions Workflows in YAML | PrettyJSON](https://prettyjson.org/learn/github-actions-yaml-workflows)

Published: 2026-06-28T00:00:00.000Z

jobs:
test:
runs-on: ubuntu-latest
strategy:
fail-fast: false
matrix:
node-version: ["22.x", "24.x"]
steps: - name: Checkout repository
uses: actions/checkout@v7 - name: Setup Node.js ${{ matrix.node-version }}
uses: actions/setup-node@v7
with:
node-version: ${{ matrix.node-version }}
cache: npm - name: Install dependencies
run: npm ci - name: Run tests
run: npm test
concurrency groups runs of this workflow that share a ref, which for a pull request is the branch. cancel-in-progress is true only when the ref is not main . A second push to a pull request cancels the test run that is already going, which saves minutes. A second push to main does not cancel the run already in progress, so a deploy you add later is not killed halfway through by the next commit.
strategy.matrix starts one job per entry. fail-fast: false lets the Node 24 job finish even when Node 22 failed, so you can see whether the failure is specific to one line. actions/checkout@v7 and actions/setup-node@v7 are major tags, not @main . Checkout v7, released in June 2026, refuses to check out a fork pull request for pull_request_target and workflow_run . If a workflow still depends on that checkout, read the v7 changelog before you move the tag. A commit SHA is stricter than a major tag when you want the action's code to stay byte-for-byte still.

...

on:
workflow_call:
inputs:
node-version:
description: Node.js line to test
required: true
type: string
secrets:
AWS_ROLE_ARN:
required: false

permissions:
contents: read

jobs:
test:
runs-on: ubuntu-latest
steps: - uses: actions/checkout@v7 - uses: actions/setup-node@v7
with:
node-version: ${{ inputs.node-version }}
cache: npm - run: npm ci - run: npm test
deploy:
needs: test
if: ${{ github.ref == 'refs/heads/main' && github.event_name == 'push' }}
runs-on: ubuntu-latest
permissions:
id-token: write
contents: read
steps: - uses: actions/checkout@v7 - uses: aws-actions/configure-aws-credentials@v6.3.0
with:
role-to-assume: ${{ secrets.AWS_ROLE_ARN }}
aws-region: us-east-1

...

What to keep true in the file

1. Pin actions to a major version or a SHA. The samples use actions/checkout@v7 , actions/setup-node@v7 , actions/upload-artifact@v7 , and aws-actions/configure-aws-credentials@v6.3.0 . Do not use @main . A major tag still moves when that major gets a new patch. A SHA does not.
2. Matrix the Node lines that are still supported. That is 22.x and 24.x on this date. Drop a line in the same commit that bumps the engines field, not months after end of life.
3. Cancel stale pull request runs, and do not cancel main. The concurrency block in the test workflow does that split on purpose.

## [GitHub Actions in Under 3 Minutes: Caching, Matrix Builds and Parallel Jobs](https://zyvop.com/github-actions-in-under-3-minutes-caching-matrix-builds-and-parallel-jobs-wq9no)

Published: 2026-11-22T00:00:00.000Z

I'll use a Node.js project, but the ideas work for any stack. Whether you actually land under three minutes depends on your test suite, so treat it as a target, not a promise.
Versions: the examples use actions/checkout@v7 , actions/setup-node@v7 and actions/cache@v6 , which were the latest major versions when I checked in November 2026. Check each action's releases page before copying.
Here is where we're headed. Every job starts at the same time, and the whole run takes as long as the slowest one, not the sum of all of them.
flowchart LR
P[Push] --> L[Lint]
P --> T1[Test shard 1]
P --> T2[Test shard 2]
P --> T3[Test shard 3]
P --> B[Build]
L --> D[All checks green]
T1 --> D
T2 --> D
T3 --> D
B --> D

Step 0: Find out where the time goes

Open a recent run, click into the job, and look at the time next to each step. Write down the three slowest.
Everything below targets those three. If your install takes 10 seconds, skip the caching section and spend your effort on the tests.

Step 1: Cache your dependencies

This is often the biggest win for the least effort. Without a cache, every run downloads every package again.
The easy way is the cache option on the setup action:

- uses: actions/checkout@v7

- uses: actions/setup-node@v7
  with:
  node-version: 24
  cache: npm

- run: npm ci
  The cache key comes from a hash of your lockfile, so it refreshes itself whenever your dependencies change.
  Heads up: this caches npm's download cache, not your node_modules folder. npm ci still runs, but it reads packages from disk instead of the network. Python, Java, Go, Ruby and .NET have the same shortcut in their own setup actions.

...

Step 3: Use a matrix, for coverage or for speed

A matrix turns one job definition into many jobs, one per combination of values. It has two uses.
For coverage , run the same job on several versions:
strategy:
matrix:
node: [22, 24]
steps:

- uses: actions/setup-node@v7
  with:
  node-version: ${{ matrix.node }}
  cache: npm
  For speed , split one slow test suite into shards that run side by side:
  strategy:
  fail-fast: false
  matrix:
  shard: [1, 2, 3]
  steps:
- run: npm test -- --shard=${{ matrix.shard }}/3
  Jest, Vitest and Playwright all have a --shard flag. Jest and Vitest split by test file, not by individual test, so one giant file won't be divided. For other runners, look for the equivalent option.
  A few matrix rules worth knowing:

## [actions/setup-node: install Node.js in GitHub Actions](https://hysenlabs.com/en/projects/actions-setup-node)

Published: 2026-09-23T00:00:00.000Z

Open-source project
actions/setup-node avatar
actions/setup-node

actions/setup-node installs and configures Node.js for GitHub Actions

Set up your GitHub Actions workflow with a specific version of node.js
4,969 stars 1,716 forks TypeScript MIT
GitHub Save

At a glance

What is it? actions/setup-node is a GitHub Action that downloads and caches a chosen Node.js version, sets it on the PATH, caches dependencies, and registers problem matchers, with the current major at version 7.
Who is it for? actions/setup-node is a focused GitHub Action that gives workflows a predictable Node.js toolchain: it downloads and caches the version you request, places it on the PATH, and optionally caches your package manager dependencies. Recent releases have pushed the internals to ESM and made npm caching automatic, while keeping the inputs stable.
Can I use it commercially? Yes.

...

It pulls LTS versions from the actions/node-versions releases, and on a miss or failure it falls back to downloading directly from the official Node.js distribution site.

A basic workflow that runs your tests

A typical setup pairs actions/checkout with actions/setup-node, then runs your package scripts. The example below pins the Node version to 24 and turns off automatic npm caching because the project does not need it.
yaml Copy
steps:

- uses: actions/checkout@v7
- uses: actions/setup-node@v7
  with:
  node-version: 24
  package-manager-cache: false # Disable automatic npm caching if not required
- run: npm ci
- run: npm test
  After setup, the workflow runs npm ci to install from the lockfile and npm test to execute the suite. Because setup-node placed the chosen Node version on the PATH, both commands run against that version.

Caching dependencies for npm, yarn, and pnpm

...

- uses: actions/checkout@v7
- uses: actions/setup-node@v7
  with:
  node-version: 24
  cache: 'npm'
- run: npm ci
- run: npm test

The Node.js version syntax you can request

The node-version input follows the Semantic Versioning specification. You can ask for a major version such as 22 or 24, a more specific version such as 20.19 or 22.17.1, or an NVM style LTS alias such as lts/iron, lts/jod, or lts/_. You can also request the latest release with _ or with latest, current, or node.
The values latest, current, and node always resolve to the newest distribution version, which the action then downloads from actions/node-versions if possible, or directly from Node.js if not. A separate node-version-file input lets you point at a file that carries the version, such as package.json, mise.toml, .nvmrc, .node-version, or .tool-versions. If both node-version and node-version-file are given, node-version wins.

## [actions/setup-node: install Node.js in GitHub Actions](https://hysenlabs.com/projects/actions-setup-node)

Published: 2026-09-23T00:00:00.000Z

Advertisement
Open-source project
actions/setup-node avatar
actions/setup-node

actions/setup-node installs and configures Node.js for GitHub Actions

Set up your GitHub Actions workflow with a specific version of node.js
4,982 stars 1,720 forks TypeScript MIT
GitHub Save

At a glance

What is it? actions/setup-node is a GitHub Action that downloads and caches a chosen Node.js version, sets it on the PATH, caches dependencies, and registers problem matchers, with the current major at version 7.
Who is it for? actions/setup-node is a focused GitHub Action that gives workflows a predictable Node.js toolchain: it downloads and caches the version you request, places it on the PATH, and optionally caches your package manager dependencies. Recent releases have pushed the internals to ESM and made npm caching automatic, while keeping the inputs stable.
Can I use it commercially? Yes.

...

What changed across versions 5, 6, and 7

Version 7 migrated the action's internals to ESM for compatibility with the latest @actions/\* packages. The README states there are no changes to action inputs, outputs, or behavior. The one breaking change is the removal of the dummy NODE_AUTH_TOKEN fallback, which could quietly affect the generated .npmrc with a non-functional token. After this change, setting registry-url without NODE_AUTH_TOKEN may break legacy Yarn Classic 1.x and older Node or npm, and pnpm may warn, while npm Trusted Publishing (OIDC) is unaffected because it does not use that token.
Version 6 turned on caching automatically for npm projects when the packageManager field names npm, and it removed the deprecated always-auth input.

---

## Assistant

_Thinking:_

Good. Now formulate Round 1 with maybe 5 questions. Need follow skill format exactly, number Q1 etc, recommended answer arrow. Word questions so yes accepts recommendation.

Need avoid asking too many? Frontier should be full. Let's enumerate independent questions:

Q1 Detection mechanism: dorny/paths-filter@v4 (latest v4.0.3) recommended. Options: third-party action vs custom git diff script vs built-in `on.push.paths`/`pull_request.paths` (but built-in can't do per-job and breaks required checks). Ask.

Q2 Job topology / required check: recommended split conditional jobs + always-running `ci` gate job; update branch protection to require `ci` instead of `build`. Alternative: keep single `build` job with step-level conditions, no branch protection change. Need phrase so "yes" accepts recommended.

Q3 Docker verification scope: recommended add a Docker-specific job that preserves verify.sh behavior by invoking existing `./scripts/verification/verify.sh`? Hmm need decide. Let's think about "avoid duplicating workflow logic" and "preserve Docker-based verification behavior". If Q2 split jobs with gate, and we add `verify` job calling verify.sh, it re-runs format/lint/build/test — duplication across jobs (not workflow logic necessarily, but script logic). Could instead keep `verify` job only for Docker changes and have it call verify.sh; code changes also trigger code jobs but not verify job, so no duplication for code-only PRs. Shared changes trigger both, some duplication. Acceptable? Or refactor verify.sh into `verify:code` and `verify:docker` to avoid duplication, but that modifies script and is more scope. Need ask.

Maybe recommended: keep verify.sh unchanged and add a `verify` job that runs it only when Docker-related files change; don't run it on every code change. This preserves Docker behavior exactly and limits duplication. Is that sensible? If Docker files change, verify.sh runs all checks + smoke test — good. If source code changes, code jobs run. If both, both run. Fine.

But "Preserve Docker-based verification behavior" might mean local script must remain working; CI adding job is fine. Need ask if they want CI to run Docker verification at all. Recommended: yes, add conditional Docker verification job that calls verify.sh unchanged. This is a decision.

Q4 Pattern granularity: recommended one `backend` filter for all code checks (apps, libs, test, prisma, configs, package files), plus `docker`, `ci`, `docs` filters. Per-app filters not needed because npm scripts are repo-wide. Ask.

Q5 Push behavior: recommended same filtering on push and PR; on push, paths-filter compares against previous commit on that branch. Also maybe restrict concurrency cancel only on PR? Not asked. Ask if push should run filtered or full. Recommended filtered.

Q6 Documentation classification: `docs/**`, `prompts/**`, `README.md`, `.github/*.md`, etc. treated docs-only. Recommended yes.

Q7 Action versions / pinning: recommended bump setup-node@v4→v7 and use dorny/paths-filter@v4; keep checkout@v7; use major tags consistent with Dependabot, not SHA pinning. Ask. This is independent enough.

That's 7 questions. Maybe too many but frontier is broad. Need include fact that CI currently has no Docker job; mention in Q3. Need maybe mention branch protection script requires `build`. Good.

Need ensure each question worded so "yes" accepts recommendation. E.g. "Should I use dorny/paths-filter@v4 ...?" arrow "Yes — ...". Good.

Let's write round 1 in required format. Need not create plan file. Use markdown. Keep concise but complete.

Potential issue: Q2 and Q7 both about versions; fine.

Need maybe mention that subagent found no existing path filtering and only one job `build`. Good context before questions. Provide short preamble.

Let's produce.

I checked the repo: there is one workflow (`.github/workflows/ci.yml`) with a single required job named `build`; no existing path filtering or reusable actions; `verify.sh` exists locally but CI does not currently run Docker verification. Branch protection requires `build` (`scripts/github/protect-main.sh:19`, `.github/CONTRIBUTING.md:28`).

Here is the first round of decisions.

❓ **Q1 - Change-detection mechanism**: Should I use `dorny/paths-filter@v4` (currently v4.0.3, node24 runtime, supports both `pull_request` and `push`) to compute change flags in one small job, and gate other jobs on those flags? The alternatives are a custom `git diff` script (more maintenance, fork/base edge cases) or built-in `on.push.paths`/`pull_request.paths` (cannot filter individual jobs and leaves required checks pending for skipped runs).

➡️ Yes — use `dorny/paths-filter@v4`.

---

❓ **Q2 - Job topology and required check**: Should I split the workflow into conditional jobs (`lint`, `build`, `test`, `verify`, etc.) plus one always-running final `ci` gate job that passes only when no required job failed, then change branch protection to require `ci` instead of `build`? The alternative is keeping the single `build` job and making its steps conditional, which needs no branch-protection change but does not give per-check jobs.

➡️ Yes — split jobs plus an always-running `ci` gate; require `ci`.

---

❓ **Q3 - Docker verification scope**: CI currently does not call `scripts/verification/verify.sh`. Should I add a conditional `verify` job that runs the existing `verify.sh` unchanged (format, lint, build, unit tests, compose config, Docker smoke test) when Docker-related files change, rather than adding Docker checks to every code PR?

➡️ Yes — add a Docker-gated `verify` job calling the existing script unchanged.

---

❓ **Q4 - Pattern granularity**: Should change detection distinguish only four areas — `backend` (all app source, libs, tests, Prisma, package/config files), `docker` (Dockerfile, compose files, `.dockerignore`, `verify.sh`), `ci` (the workflow and CI helper scripts), and `docs` — rather than per-app filters, given that the npm scripts format/lint/build/test the whole backend at once?

➡️ Yes — four area filters: `backend`, `docker`, `ci`, `docs`.

---

❓ **Q5 - Push behaviour**: Should `push` events use the same filtered logic as `pull_request` events (paths-filter compares a push against the previous commit on that branch), rather than running all checks on every push?

➡️ Yes — filter both `pull_request` and `push` the same way.

---

❓ **Q6 - Documentation scope**: Should docs-only changes include `README.md`, `docs/**`, `prompts/**`, `.github/*.md`, and issue/PR templates — meaning they trigger no application jobs, only the gate — while changes to configs, lockfiles, Docker files, and workflow files still trigger the checks they affect?

➡️ Yes — treat all of those as docs-only.

---

❓ **Q7 - Action versions**: Should I bump `actions/setup-node@v4` to `actions/setup-node@v7`, keep `actions/checkout@v7`, use `dorny/paths-filter@v4`, and stay on major-version tags (consistent with the repo’s Dependabot setup) rather than pinning full commit SHAs?

➡️ Yes — use checkout v7, setup-node v7, paths-filter v4, major tags.

---

## User

apply

---

## Assistant

_Thinking:_

We got user "apply" — they accepted? But they didn't answer questions explicitly. "apply" likely means implement recommendations. Need implement. Need follow grilling? User switched mode and said apply. Skill grilling said don't act until shared understanding confirmed. "apply" can be considered confirmation of recommended answers? They said apply, likely yes to recommended answers. Need proceed. But let's consider if we should ask remaining rounds first. We asked 7 questions; user says apply. That indicates accept recommendations. We should implement. Need not ask more unless critical ambiguities remain. We need build workflow, maybe composite action, gate job, update docs/scripts, verification steps. Need be careful in Plan mode off; can modify files. Need implement robust workflow.

Let's design fully.

Facts:

- Working tree on branch `ci/run-tests-on-change` with untracked `backend/test/integration/.gitkeep`.
- Need update `.github/workflows/ci.yml`.
- Need likely add composite action to avoid duplication: `.github/actions/setup-backend/action.yml`. Need decide if required. We recommended split jobs; to avoid duplicating workflow logic, composite action is good. Need ensure it works with `defaults.run.working-directory`? Composite actions don't inherit defaults from caller? Actually defaults at workflow level apply to steps in jobs, but composite action steps run in their own context and do not inherit defaults? Need investigate. Better write absolute paths in composite action using `with` path? Simpler: keep setup steps duplicated in each job? "Avoid duplicating workflow logic" could be satisfied by using a composite action. Need implement composite action carefully.

Could instead use YAML anchors to define reusable steps; GitHub Actions supports YAML anchors? Need verify. But composite action is standard and maintained. Let's build.

Need think about dorny/paths-filter behavior details:

- On PR: uses GitHub API to list changed files. Needs `pull-requests: read` permission. With `contents: read` top-level. We can set job-level `permissions: contents: read; pull-requests: read` for `changes`.
- On push: if base not specified, uses default branch? For `push` to non-default branch, docs say "if base is specified explicitly, changes are detected against provided ref; if base is not specified, action detects changes against default branch"? Let's check README. Need accurate. Search webfetch official README.

**Tool: webfetch**

**Input:**

```json
{
  "url": "https://raw.githubusercontent.com/dorny/paths-filter/v4.0.3/README.md",
  "format": "text"
}
```

# Paths Changes Filter

[GitHub Action](https://github.com/features/actions) that enables conditional execution of workflow steps and jobs, based on the files modified by pull request, on a feature
branch, or by the recently pushed commits.

Run slow tasks like integration tests or deployments only for changed components. It saves time and resources, especially in monorepo setups.
GitHub workflows built-in [path filters](https://docs.github.com/en/actions/reference/workflow-syntax-for-github-actions#onpushpull_requestpaths)
don't allow this because they don't work on a level of individual jobs or steps.

**Real world usage examples:**

- [sentry.io](https://sentry.io/) - [backend.yml](https://github.com/getsentry/sentry/blob/2ebe01feab863d89aa7564e6d243b6d80c230ddc/.github/workflows/backend.yml#L36)
- [GoogleChrome/web.dev](https://web.dev/) - [lint-workflow.yml](https://github.com/GoogleChrome/web.dev/blob/3a57b721e7df6fc52172f676ca68d16153bda6a3/.github/workflows/lint-workflow.yml#L26)
- [blog post Configuring python linting to be part of CI/CD using GitHub actions](https://dev.to/freshbooks/configuring-python-linting-to-be-part-of-cicd-using-github-actions-1731#what-files-does-it-run-against) - [py_linter.yml](https://github.com/iamtodor/demo-github-actions-python-linter-configuration/blob/main/.github/workflows/py_linter.yml#L31)

## Supported workflows

- **Pull requests:**
  - Workflow triggered by **[pull_request](https://docs.github.com/en/actions/reference/events-that-trigger-workflows#pull_request)**
    or **[pull_request_target](https://docs.github.com/en/actions/reference/events-that-trigger-workflows#pull_request_target)** event
  - Changes are detected against the pull request base branch
  - Uses GitHub REST API to fetch a list of modified files
  - Requires [pull-requests: read](https://docs.github.com/en/actions/using-jobs/assigning-permissions-to-jobs) permission
- **Feature branches:**
  - Workflow triggered by **[push](https://docs.github.com/en/actions/reference/events-that-trigger-workflows#push)**
    or any other **[event](https://docs.github.com/en/free-pro-team@latest/actions/reference/events-that-trigger-workflows)**
  - The `base` input parameter must not be the same as the branch that triggered the workflow
  - Changes are detected against the merge-base with the configured base branch or the default branch
  - Uses git commands to detect changes - repository must be already [checked out](https://github.com/actions/checkout)
- **[Merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue):**
  - Workflow triggered by **[merge_group](https://docs.github.com/en/actions/reference/events-that-trigger-workflows#merge_group)**
  - The `base` and `ref` input parameters default to commit hashes from the event
    unless explicitly specified.
  - Uses git commands to detect changes - repository must be already [checked out](https://github.com/actions/checkout)
- **Master, Release, or other long-lived branches:**
  - Workflow triggered by **[push](https://docs.github.com/en/actions/reference/events-that-trigger-workflows#push)** event
    when `base` input parameter is the same as the branch that triggered the workflow:
    - Changes are detected against the most recent commit on the same branch before the push
  - Workflow triggered by any other **[event](https://docs.github.com/en/free-pro-team@latest/actions/reference/events-that-trigger-workflows)**
    when `base` input parameter is commit SHA:
    - Changes are detected against the provided `base` commit
  - Workflow triggered by any other **[event](https://docs.github.com/en/free-pro-team@latest/actions/reference/events-that-trigger-workflows)**
    when `base` input parameter is the same as the branch that triggered the workflow:
    - Changes are detected from the last commit
  - Uses git commands to detect changes - repository must be already [checked out](https://github.com/actions/checkout)
- **Local changes**
  - Workflow triggered by any event when `base` input parameter is set to `HEAD`
  - Changes are detected against the current HEAD
  - Untracked files are ignored

## Example

```yaml
- uses: dorny/paths-filter@v4
  id: changes
  with:
    filters: |
      src:
        - 'src/**'

  # run only if some file in 'src' folder was changed
- if: steps.changes.outputs.src == 'true'
  run: ...
```

For more scenarios see [examples](#examples) section.

## Notes

- **Security:** `${FILTER_NAME}_files` outputs contain filenames that may be attacker-influenced on pull requests.
  Do not interpolate them directly into a `run:` script with `${{ ... }}`.
  Pass the value through `env:` and reference the variable from the shell instead.
  See [Custom processing of changed files](#custom-processing-of-changed-files).
- Paths expressions are evaluated using [picomatch](https://github.com/micromatch/picomatch) library.
  Documentation for path expression format can be found on the project GitHub page.
- Picomatch [dot](https://github.com/micromatch/picomatch#options) option is set to true.
  Globbing will also match paths where file or folder name starts with a dot.
- It's recommended to quote your path expressions with `'` or `"`. Otherwise, you will get an error if it starts with `*`.
- Local execution with [act](https://github.com/nektos/act) works only with alternative runner image. Default runner doesn't have `git` binary.
  - Use: `act -P ubuntu-latest=nektos/act-environments-ubuntu:18.04`
- Git `dubious ownership` errors in [container jobs](https://docs.github.com/en/actions/using-containerized-services/running-jobs-in-a-container) are handled automatically -
  the action retries with a temporary `HOME` containing a `safe.directory` entry, the same technique used by [actions/checkout](https://github.com/actions/checkout).
  Only if fetching relies on credentials stored in `HOME`-relative files (e.g. `~/.git-credentials` or `~/.netrc`),
  mark the repository as safe yourself in a step before this action: `git config --global --add safe.directory "$GITHUB_WORKSPACE"`

## What's New

- Add `some-with-excludes` value of the `predicate-quantifier` input parameter
- Automatic workaround for git `dubious ownership` errors in container jobs
- New major release `v4` after update to Node 24 [Breaking change]
- Add `ref` input parameter
- Add `list-files: csv` format
- Configure matrix job to run for each folder with changes using `changes` output
- Improved listing of matching files with `list-files: shell` and `list-files: escape` options
- Paths expressions are now evaluated using [picomatch](https://github.com/micromatch/picomatch) library

For more information, see [CHANGELOG](https://github.com/dorny/paths-filter/blob/master/CHANGELOG.md)

## Usage

```yaml
- uses: dorny/paths-filter@v4
  with:
    # Defines filters applied to detected changed files.
    # Each filter has a name and a list of rules.
    # Rule is a glob expression - paths of all changed
    # files are matched against it.
    # Rule can optionally specify if the file
    # should be added, modified, or deleted.
    # For each filter, there will be a corresponding output variable to
    # indicate if there's a changed file matching any of the rules.
    # Optionally, there can be a second output variable
    # set to list of all files matching the filter.
    # Filters can be provided inline as a string (containing valid YAML document),
    # or as a relative path to a file (e.g.: .github/filters.yaml).
    # Filters syntax is documented by example - see examples section.
    filters: ""

    # Branch, tag, or commit SHA against which the changes will be detected.
    # If it references the same branch it was pushed to,
    # changes are detected against the most recent commit before the push.
    # If it is empty and action is triggered by merge_group event,
    # the base commit in the event will be used.
    # Otherwise, it uses git merge-base to find the best common ancestor between
    # current branch (HEAD) and base.
    # When merge-base is found, it's used for change detection - only changes
    # introduced by the current branch are considered.
    # All files are considered as added if there is no common ancestor with
    # base branch or no previous commit.
    # This option is ignored if action is triggered by pull_request event,
    # unless 'token' is set to an empty string (see the 'token' input below).
    # Default: repository default branch (e.g. master)
    base: ""

    # Git reference (e.g. branch name) from which the changes will be detected.
    # Useful when workflow can be triggered only on the default branch (e.g. repository_dispatch event)
    # but you want to get changes on a different branch.
    # If this is empty and action is triggered by merge_group event,
    # the head commit in the event will be used.
    # This option is ignored if action is triggered by pull_request event.
    # default: ${{ github.ref }}
    ref:

    # How many commits are initially fetched from the base branch.
    # If needed, each subsequent fetch doubles the
    # previously requested number of commits until the merge-base
    # is found, or there are no more commits in the history.
    # This option takes effect only when changes are detected
    # using git against base branch (feature branch workflow).
    # Default: 100
    initial-fetch-depth: ""

    # Enables listing of files matching the filter:
    #   'none'  - Disables listing of matching files (default).
    #   'csv'   - Coma separated list of filenames.
    #             If needed, it uses double quotes to wrap filename with unsafe characters.
    #   'json'  - File paths are formatted as JSON array.
    #   'shell' - Space delimited list usable as command-line argument list in Linux shell.
    #             If needed, it uses single or double quotes to wrap filename with unsafe characters.
    #   'escape'- Space delimited list usable as command-line argument list in Linux shell.
    #             Backslash escapes every potentially unsafe character.
    # Default: none
    list-files: ""

    # Relative path under $GITHUB_WORKSPACE where the repository was checked out.
    working-directory: ""

    # Personal access token used to fetch a list of changed files
    # from GitHub REST API.
    # It's only used if action is triggered by a pull request event.
    # GitHub token from workflow context is used as default value.
    # If an empty string is provided, the action falls back to detect
    # changes using git commands. In that case, on pull request events
    # the 'base' input overrides the pull request base - e.g. set
    # base: ${{ github.event.before }} to detect changes since the last push.
    # Default: ${{ github.token }}
    token: ""

    # Optional parameter to override the default behavior of file matching algorithm.
    # Supported values:
    #   'some'               - File is included if it matches at least one pattern (default).
    #   'every'              - File is included only if it matches all of the patterns.
    #   'some-with-excludes' - File is included if it matches at least one pattern
    #                          and no negated pattern (the ones prefixed with '!').
    #
    # An example scenario where this is useful if you would like to match all
    # .ts files in a sub-directory but not .md files.
    # The filters below will match markdown files despite the exclusion syntax UNLESS
    # you specify 'every' or 'some-with-excludes' as the predicate-quantifier parameter.
    # When you do that, it will only match the .ts files in the subdirectory as expected.
    #
    # backend:
    #  - 'pkg/a/b/c/**'
    #  - '!**/*.jpeg'
    #  - '!**/*.md'
    predicate-quantifier: "some"
```

## Outputs

- Each filter sets an output variable, named after the filter, whose text value depends on the `predicate-quantifier` setting:
  - With `predicate-quantifier: 'some'` (default):
    - `'true'` - if **any** changed file matches **at least one** of the filter's rules
    - `'false'` - if **no** changed file matches **at least one** of the filter's rules
  - With `predicate-quantifier: 'every'`:
    - `'true'` - if **any** changed file matches **all** of the filter's rules
    - `'false'` - if **no** changed file matches **all** of the filter's rules
  - With `predicate-quantifier: 'some-with-excludes'`:
    - `'true'` - if **any** changed file matches **at least one** of the filter's rules and **none** of its negated rules
    - `'false'` - if **no** changed file matches **at least one** of the filter's rules and **none** of its negated rules
- Each filter sets an output variable with the name `${FILTER_NAME}_count` to the count of matching files.
- If enabled, for each filter it sets an output variable with the name `${FILTER_NAME}_files`. It will contain a list of all files matching the filter. Treat these values as untrusted when filenames can come from pull requests.
- `changes` - JSON array with names of all filters matching any of the changed files.

## Examples

### Conditional execution

<details>
  <summary>Execute <b>step</b> in a workflow job only if some file in a subfolder is changed</summary>

```yaml
jobs:
  tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dorny/paths-filter@v4
        id: filter
        with:
          filters: |
            backend:
              - 'backend/**'
            frontend:
              - 'frontend/**'

      # run only if 'backend' files were changed
      - name: backend tests
        if: steps.filter.outputs.backend == 'true'
        run: ...

      # run only if 'frontend' files were changed
      - name: frontend tests
        if: steps.filter.outputs.frontend == 'true'
        run: ...

      # run if 'backend' or 'frontend' files were changed
      - name: e2e tests
        if: steps.filter.outputs.backend == 'true' || steps.filter.outputs.frontend == 'true'
        run: ...
```

</details>

<details>
  <summary>Execute <b>job</b> in a workflow only if some file in a subfolder is changed</summary>

```yml
jobs:
  # JOB to run change detection
  changes:
    runs-on: ubuntu-latest
    # Required permissions
    permissions:
      pull-requests: read
    # Set job outputs to values from filter step
    outputs:
      backend: ${{ steps.filter.outputs.backend }}
      frontend: ${{ steps.filter.outputs.frontend }}
    steps:
      # For pull requests it's not necessary to checkout the code
      - uses: dorny/paths-filter@v4
        id: filter
        with:
          filters: |
            backend:
              - 'backend/**'
            frontend:
              - 'frontend/**'

  # JOB to build and test backend code
  backend:
    needs: changes
    if: ${{ needs.changes.outputs.backend == 'true' }}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - ...

  # JOB to build and test frontend code
  frontend:
    needs: changes
    if: ${{ needs.changes.outputs.frontend == 'true' }}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - ...
```

</details>

<details>
<summary>Use change detection to configure matrix job</summary>

```yaml
jobs:
  # JOB to run change detection
  changes:
    runs-on: ubuntu-latest
    # Required permissions
    permissions:
      pull-requests: read
    outputs:
      # Expose matched filters as job 'packages' output variable
      packages: ${{ steps.filter.outputs.changes }}
    steps:
      # For pull requests it's not necessary to checkout the code
      - uses: dorny/paths-filter@v4
        id: filter
        with:
          filters: |
            package1: src/package1
            package2: src/package2

  # JOB to build and test each of modified packages
  build:
    needs: changes
    strategy:
      matrix:
        # Parse JSON array containing names of all filters matching any of changed files
        # e.g. ['package1', 'package2'] if both package folders contains changes
        package: ${{ fromJSON(needs.changes.outputs.packages) }}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - ...
```

</details>

### Change detection workflows

<details>
  <summary><b>Pull requests:</b> Detect changes against PR base branch</summary>

```yaml
on:
  pull_request:
    branches: # PRs to the following branches will trigger the workflow
      - master
      - develop
  # Optionally you can use the action in the merge queue
  # if your repository enables the feature.
  merge_group:
    branches:
      - master
      - develop
jobs:
  build:
    runs-on: ubuntu-latest
    # Required permissions
    permissions:
      contents: read # required by actions/checkout
      pull-requests: read # required by dorny/paths-filter
    steps:
      - uses: actions/checkout@v6
      - uses: dorny/paths-filter@v4
        id: filter
        with:
          filters: ... # Configure your filters
```

</details>

<details>
  <summary><b>Feature branch:</b> Detect changes against configured base branch</summary>

```yaml
on:
  push:
    branches: # Push to following branches will trigger the workflow
      - feature/**
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          # This may save additional git fetch roundtrip if
          # merge-base is found within latest 20 commits
          fetch-depth: 20
      - uses: dorny/paths-filter@v4
        id: filter
        with:
          base: develop # Change detection against merge-base with this branch
          filters: ... # Configure your filters
```

</details>

<details>
  <summary><b>Long lived branches:</b> Detect changes against the most recent commit on the same branch before the push</summary>

```yaml
on:
  push:
    branches: # Push to the following branches will trigger the workflow
      - master
      - develop
      - release/**
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: dorny/paths-filter@v4
        id: filter
        with:
          # Use context to get the branch where commits were pushed.
          # If there is only one long-lived branch (e.g. master),
          # you can specify it directly.
          # If it's not configured, the repository default branch is used.
          base: ${{ github.ref }}
          filters: ... # Configure your filters
```

</details>

<details>
  <summary><b>Local changes:</b> Detect staged and unstaged local changes</summary>

```yaml
on:
  push:
    branches: # Push to following branches will trigger the workflow
      - master
      - develop
      - release/**
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6

        # Some action that modifies files tracked by git (e.g. code linter)
      - uses: johndoe/some-action@v1

        # Filter to detect which files were modified
        # Changes could be, for example, automatically committed
      - uses: dorny/paths-filter@v4
        id: filter
        with:
          base: HEAD
          filters: ... # Configure your filters
```

</details>

### Advanced options

<details>
  <summary>Define filter rules in own file</summary>

```yaml
- uses: dorny/paths-filter@v4
      id: filter
      with:
        # Path to file where filters are defined
        filters: .github/filters.yaml
```

</details>

<details>
  <summary>Use YAML anchors to reuse path expression(s) inside another rule</summary>

```yaml
- uses: dorny/paths-filter@v4
      id: filter
      with:
        # &shared is YAML anchor,
        # *shared references previously defined anchor
        # src filter will match any path under common, config and src folders
        filters: |
          shared: &shared
            - common/**
            - config/**
          src:
            - *shared
            - src/**
```

</details>

<details>
  <summary>Consider if file was added, modified or deleted</summary>

```yaml
- uses: dorny/paths-filter@v4
      id: filter
      with:
        # Changed file can be 'added', 'modified', or 'deleted'.
        # By default, the type of change is not considered.
        # Optionally, it's possible to specify it using nested
        # dictionary, where the type of change composes the key.
        # Multiple change types can be specified using `|` as the delimiter.
        filters: |
          shared: &shared
            - common/**
            - config/**
          addedOrModified:
            - added|modified: '**'
          allChanges:
            - added|deleted|modified: '**'
          addedOrModifiedAnchors:
            - added|modified: *shared
```

</details>

<details>
  <summary>Detect changes in folder only for some file extensions</summary>

```yaml
- uses: dorny/paths-filter@v4
      id: filter
      with:
        # This makes it so that all the patterns have to match a file for it to be
        # considered changed. Because we have the exclusions for .jpeg and .md files
        # the end result is that if those files are changed they will be ignored
        # because they don't match the respective rules excluding them.
        #
        # This can be leveraged to ensure that you only build & test software changes
        # that have real impact on the behavior of the code, e.g. you can set up your
        # build to run when Typescript/Rust/etc. files are changed but markdown
        # changes in the diff will be ignored and you consume less resources to build.
        predicate-quantifier: 'every'
        filters: |
          backend:
            - 'pkg/a/b/c/**'
            - '!**/*.jpeg'
            - '!**/*.md'
```

</details>

<details>
  <summary>Detect changes in multiple unrelated paths and exclude some file extensions</summary>

```yaml
- uses: dorny/paths-filter@v4
  id: filter
  with:
    # With 'some-with-excludes' a file is matched when it matches at least one pattern
    # and none of the negated ones. The filter below therefore matches all the files
    # in the 'mobile' folder and the workflow file, but never a markdown file or
    # anything in 'mobile/.config'.
    #
    # An exclusion is final - a file excluded by one pattern can't be included back
    # by another one. Consequently, a filter consisting of negated patterns only
    # never matches anything.
    predicate-quantifier: "some-with-excludes"
    filters: |
      mobile:
        - 'mobile/**'
        - '!mobile/**/*.md'
        - '!mobile/.config/**'
        - '.github/workflows/test_mobile.yml'
```

</details>

### Custom processing of changed files

<details>
  <summary>Passing list of modified files as command line args in Linux shell</summary>

```yaml
- uses: dorny/paths-filter@v4
  id: filter
  with:
    # Enable listing of files matching each filter.
    # Paths to files will be available in `${FILTER_NAME}_files` output variable.
    # Paths will be escaped and space-delimited.
    # Output is usable as command-line argument list in Linux shell
    list-files: shell

    # In this example changed files will be checked by linter.
    # It doesn't make sense to lint deleted files.
    # Therefore we specify we are only interested in added or modified files.
    filters: |
      markdown:
        - added|modified: '*.md'
- name: Lint Markdown
  if: ${{ steps.filter.outputs.markdown == 'true' }}
  env:
    MARKDOWN_FILES: ${{ steps.filter.outputs.markdown_files }}
  run: npx textlint $MARKDOWN_FILES
```

When passing file lists to shell commands, use `env:` as shown above. Do not write `${{ steps.filter.outputs.markdown_files }}` directly inside the `run:` script.

</details>

<details>
  <summary>Passing list of modified files as JSON array to another action</summary>

```yaml
- uses: dorny/paths-filter@v4
  id: filter
  with:
    # Enable listing of files matching each filter.
    # Paths to files will be available in `${FILTER_NAME}_files` output variable.
    # Paths will be formatted as JSON array
    list-files: json

    # In this example all changed files are passed to the following action to do
    # some custom processing.
    filters: |
      changed:
        - '**'
- name: Lint Markdown
  uses: johndoe/some-action@v1
  with:
    files: ${{ steps.filter.outputs.changed_files }}
```

The `json` and `csv` formats are intended as structured data for scripts, programs, or other actions. Passing them to an action input as above is fine. Do not interpolate `json` or `csv` outputs directly into a `run:` script.

</details>

## See also

- [test-reporter](https://github.com/dorny/test-reporter) - Displays test results from popular testing frameworks directly in GitHub

## License

The scripts and documentation in this project are released under the [MIT License](https://github.com/dorny/paths-filter/blob/master/LICENSE)

---

## Assistant

_Thinking:_

Important: on push to feature branch, if base not set, default branch is used and merge-base finds branch changes — that's actually good (checks changes introduced by branch since diverging from main). But for push to main, base default branch == current branch? Docs: "If `base` input parameter is the same as branch that triggered workflow, changes are detected against most recent commit before push." Default is repository default branch, so on push to main base=main -> works. On feature branch push, base=main -> merge-base diff -> all branch changes. That means on each push to feature branch, it checks all files changed on branch, not just latest commit. Constraint "works for both pull_request and push events" — okay. But if user wanted previous commit comparison, our Q5 wording said compares against previous commit on that branch; that's only true for long-lived branches. Need adjust implementation to match expected? We recommended "same filtered logic as PR" and phrase "compares a push against previous commit on that branch". To strictly match, set `base: ${{ github.ref }}` for push? But that would fail for feature branch? Docs say if base same as branch -> most recent commit before push. That works for any branch. But for PR event, base input ignored. Could set `base: ${{ github.ref }}` unconditionally; on PR ignored, on push compares against previous commit. That matches our Q5 wording. But is that desirable? For branch protection, push to main should check only latest commit's changes; but main PR merge commits contain all changes? Wait on push to main after merge, `github.event.before` is prior main commit, diff = merge commit including all PR changes, so fine. For feature branch push, diff = last commit only. If previous push had changes, CI ran then. Fine. Need use `base: ${{ github.ref }}` and checkout with fetch-depth: 2? Docs for long-lived branches: checkout default depth 1, action fetches more as needed? It says uses git commands, may need fetch. To be safe, `fetch-depth: 0` in changes job checkout for push. But for PR, checkout not necessary; but we can checkout anyway. Need `actions/checkout@v7` with `fetch-depth: 0` in changes job. However docs example for long-lived says default checkout works; action handles fetch. But full history is safer. Cost minor.

Need design filters. We recommended four areas: backend, docker, ci, docs. Need job mapping:

- changes job outputs: backend, docker, ci, docs.
- lint job: if backend == true || ci == true? Why ci changes should trigger necessary checks? Workflow changes should trigger checks to validate pipeline. Also `ci` filter includes `.github/workflows/**`, `scripts/github/protect-main.sh`, maybe `.github/filters.yaml` if added. Should workflow-only change trigger lint/build/test? Probably yes to validate pipeline. Q6 says "changes to configs, lockfiles, Docker files, and workflow files still trigger the checks they affect". We need decide which checks CI changes affect. To be safe, CI changes trigger all code checks + verify? But if only branch protection script changes, running all app checks is wasteful. Yet "necessary checks" maybe code checks for workflow changes. Could set `ci` changes trigger lint/build/test (so pipeline self-tests) and verify (docker) maybe not necessary. Hmm.

Could simplify: use a single output `code` that ORs backend + ci + docker? Actually:

- backend filter includes backend source/config/package files.
- docker filter includes docker files + verify.sh
- ci filter includes workflow + protect script
- docs filter includes docs only

Jobs:

- lint: if backend or ci
- build: if backend or ci
- test: if backend or ci
- verify: if docker or ci? If workflow changes to verify job, should run verify. Also backend changes? Q3 said verify only when Docker-related files change. So docker or ci.
- gate: always.

But if package.json changes, backend filter true → lint/build/test. Good.
If package-lock changes, backend true. Good.
If tsconfig/eslint/prettier/nest-cli/.nvmrc/.env.example? `.env.example` maybe config; include backend/** covers all backend files, including `.env.example`, prisma, etc. Good.
If docker/Dockerfile changes, docker true → verify. Does build need to run too? verify.sh runs format/lint/build/test internally, so yes coverage. But if Docker-only change, lint/build/test jobs skipped, verify runs them. Good.
If workflow changes (`ci` true), lint/build/test + verify run. Might be heavy but validates pipeline. Could limit to lint/build/test only; verify job's own logic changed would not be tested. Better include verify too.
If docs-only change, all skip, gate passes. Good.
If root `.gitignore` changes? Not covered. Should it? Maybe not. `.dockerignore` in docker filter. `.gitignore` maybe not. Need include root config files? "configuration files, etc." Might include `.gitignore`, `.dockerignore`, `.nvmrc` (backend), `eslint.config.mjs`, etc. Our backend/** covers backend configs. Root `.gitignore` not affecting code checks. Could include in docs? Hmm. Maybe add to `ci` or `backend`? Let's think. Root `.gitignore` affects which files are tracked, not checks. Not necessary. `.dockerignore` affects Docker build, so include docker. Also `docker/**`. `scripts/verification/verify.sh` docker. `scripts/github/protect-main.sh` ci. `.github/workflows/**` ci. `.github/dependabot.yml` maybe ci? Dependency updates affect package-lock; dependabot config change doesn't need checks. But maybe include `.github/dependabot.yml` in ci? Not necessary. Keep simple.

Need handle `docs` output? Do we need it? Gate doesn't need docs; but output useful for logging. We could include docs filter to explicitly classify docs and maybe use in gate summary. But if no job uses `docs`, dorny still outputs it. Requirement "list patterns associated with each CI job" — docs has no job. Fine. Could include docs output in changes job for transparency. Maybe gate job logs which filters changed, including docs. Gate needs outputs backend, docker, ci, docs to print summary. Good.

Need gate logic. GitHub Actions: `if: always()` on gate. It needs all jobs: `needs: [changes, lint, build, test, verify]`. `needs.changes` always succeeds (unless action fails). Gate expression must fail if any needed job failed or cancelled, but treat skipped as okay. Need careful: `contains(needs.*.result, 'failure')` etc. But with `needs` context, `needs.*.result` is a list? In GitHub expressions, `needs.*.result` maybe not directly supported? Common pattern: `if: always() && (needs.job1.result == 'success' || needs.job1.result == 'skipped') && ...` and `failure()` detects any failure? Actually `failure()` returns true if any previous job in `needs` chain failed. `cancelled()` similar. With `always()`, we can use:

```
if: always() && !failure() && !cancelled()
```

But docs note `failure()` only true when a job in needs failed; skipped jobs aren't failures. So gate would be skipped if any failure due to `!failure()`? Wait `if: always() && !failure() && !cancelled()` — if a dependency failed, `failure()` is true, so condition false → gate job skipped, not failed. That's bad because required check would be skipped (not failure). But GitHub treats skipped required check as pending? Actually job skipped reports "skipped" status; required check may be considered successful? Need know. Docs say a skipped job reports success (neutral?) Hmm earlier web said "A job skipped by a conditional reports success". Actually GitHub check conclusion is "skipped", and required status checks treat skipped as success? I recall: "Skipped checks are treated as successful by required status checks" maybe yes. But we don't want gate skipped on failure; we want it to fail so branch protection blocks. So gate must run and explicitly fail if any failure.

Common pattern:

```
if: ${{ always() }}
steps:
  - name: Check results
    run: |
      if [[ "${{ needs.lint.result }}" == "failure" || ... ]]; then exit 1; fi
```

Need avoid expression injection? `needs.*.result` is safe (enum). Use env to pass:

```
env:
  LINT: ${{ needs.lint.result }}
  ...
run: |
  for result in "$LINT" ...; do
    if [ "$result" = "failure" ] || [ "$result" = "cancelled" ]; then exit 1; fi
  done
```

Need also handle `changes` job failure/cancelled. Include changes result too. If changes fails, gate fails. Good.
Need if gate should pass when all skipped except changes success. Yes.

Need job names. If we rename from `build` to `ci`, branch protection script and docs update. We recommended. Need update:

- `scripts/github/protect-main.sh`: contexts ["ci"]
- `.github/CONTRIBUTING.md`: replace `build` with `ci` in lines 8, 19-20, 28.
- `README.md`: lines 21, 134-145, 192 maybe references `build`.
- `.github/PULL_REQUEST_TEMPLATE.md`: line 12.
  Need read those files to edit precisely. Also maybe `docs/requirements.md` no. Need read relevant sections.

Need create composite action. Let's design `.github/actions/setup-backend/action.yml`:

```
name: Set up backend
description: Check out the repo, install Node and backend dependencies, generate Prisma client.
runs:
  using: composite
  steps:
    - name: Check out repository
      uses: actions/checkout@v7
      with:
        fetch-depth: 0   # not needed here; changes job handles. Could keep 1 for speed.
    - name: Set up Node.js
      uses: actions/setup-node@v4 -> v7
      with:
        node-version-file: backend/.nvmrc
        cache: npm
        cache-dependency-path: backend/package-lock.json
    - name: Install dependencies from lockfile
      shell: bash
      working-directory: backend
      run: npm ci
    - name: Generate Prisma client
      shell: bash
      working-directory: backend
      env:
        DATABASE_URL: postgresql://ci:ci@localhost:5432/ci?schema=public
      run: npm run prisma:generate
```

Composite action steps support `working-directory`? For composite action steps, `working-directory` is supported at step level? I think yes for `run` steps in composite actions. But to be safe, use `run: npm ci --prefix backend`? Does `npm ci --prefix backend` work? Yes npm supports `--prefix`. But `prisma generate` with `--prefix`? `npm run prisma:generate --prefix backend` maybe works. Better use `working-directory: backend` in composite step; GitHub docs: `jobs.<job_id>.steps[*].working-directory` is supported; composite `runs.steps[*].working-directory` also supported for `run` steps. I believe yes. Let's verify quickly via web? Maybe not needed. But can avoid by `cd` in run:

```
run: |
  cd backend
  npm ci
```

with `shell: bash`. That's robust. But then we duplicate `cd`. Fine.

Env: workflow-level env currently sets DATABASE_URL and REDIS_URL. Do composite actions inherit env from caller workflow? I think yes, env at workflow/job level is available to steps in composite action? Need check. Composite actions run in same job; environment variables from workflow are available. But to be robust, define env inside composite action for DATABASE_URL (needed for prisma generate) and REDIS_URL maybe not needed. We can set in composite action. Since verify.sh might need env too; workflow-level env covers. Could keep workflow-level env and also composite env.

Need ensure `npm ci` uses Node version from backend/.nvmrc. Good.

Do we need checkout in changes job? Yes for push feature branch git diff. Use `actions/checkout@v7` with `fetch-depth: 0` and permissions `contents: read`, `pull-requests: read`. Then paths-filter with `base: ${{ github.ref }}`? Wait if base is same as current branch, action detects against most recent commit before push. On PR event, `base` ignored. On push, `github.ref` is e.g. refs/heads/main or refs/heads/ci/run-tests-on-change. Is `base: ${{ github.ref }}` accepted? Docs use `base: ${{ github.ref }}` for long-lived branches. Yes. But for feature branches, do we want compare to previous commit or merge-base with main? Our Q5 wording said previous commit. Use that.

However on push to a feature branch, if first commit of branch (no previous commit on that branch)? `github.event.before` may be all zeros; action handles no previous commit? Docs: "All files are considered as added if there is no common ancestor with base branch or no previous commit." Fine.

Need consider `pull_request` from forks: `pull-requests: read` permission with GITHUB_TOKEN works for public repo; for private fork? fine.

Need `concurrency`: current group `ci-${{ github.ref }}`, cancel-in-progress true. With multiple jobs, same. For push to main, cancel-in-progress true might cancel main run on rapid pushes; branch protection strict requires up-to-date; maybe okay. Could set `cancel-in-progress: ${{ github.event_name == 'pull_request' }}` to avoid canceling main. Not asked. Keep existing to avoid scope creep.

Need `defaults.run.working-directory: backend` currently applies to all jobs. With split jobs, verify job needs run script from root. We can remove global defaults and set working-directory per step explicitly, or keep global and override in verify step with `working-directory: .`? GitHub allows job-level/step-level override. Simpler remove global defaults and use composite action; verify job runs `./scripts/verification/verify.sh` from root (default working dir is workspace). Lint/build/test jobs use composite action and `working-directory: backend` in run steps. Need set env globally still.

Need jobs:

```
jobs:
  changes:
    name: changes
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
      pull-requests: read
    outputs:
      backend: ${{ steps.filter.outputs.backend }}
      docker: ${{ steps.filter.outputs.docker }}
      ci: ${{ steps.filter.outputs.ci }}
      docs: ${{ steps.filter.outputs.docs }}
    steps:
      - name: Check out repository
        uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - name: Detect changed files
        id: filter
        uses: dorny/paths-filter@v4
        with:
          base: ${{ github.ref }}
          filters: |
            backend: &backend
              - 'backend/**'
            docker:
              - 'docker/**'
              - '.dockerignore'
              - 'scripts/verification/verify.sh'
              - *backend?
            ci:
              - '.github/workflows/**'
              - 'scripts/github/protect-main.sh'
            docs:
              - 'README.md'
              - 'docs/**'
              - 'prompts/**'
              - '.github/**/*.md'
              - '.github/ISSUE_TEMPLATE/**'
              - '.github/PULL_REQUEST_TEMPLATE.md'
```

Wait docker filter should not include backend, because code changes already trigger code jobs. But verify.sh internally runs code checks; if backend code changes, code jobs run. Docker smoke test only needed for Docker changes. So docker filter: docker/\*\*, .dockerignore, scripts/verification/verify.sh. Also maybe `backend/package.json`, lockfile, Prisma schema affect Docker build (Dockerfile copies backend package files and runs npm ci, prisma generate). If package.json changes, backend jobs run but Docker image build behavior may change; should verify job run too? "Ensure shared files trigger necessary checks." Docker builds install deps; package changes can break Docker build. But verify.sh runs compose smoke test using local Dockerfile which copies package files. If package.json changes but Dockerfile unchanged, Docker build might break. Should Docker verify run on package changes? Our Q4 said `backend` filter includes package/config files; Q3 said verify only when Docker-related files change. Are package files "Docker-related"? They affect Docker build. Hmm. Need decide. Could have verify job condition `docker == 'true' || backend == 'true'` so any backend change runs Docker smoke test, but that makes Docker job run on every code change and duplicates code checks (verify.sh re-runs format/lint/build/test). That violates "run only relevant checks"? Maybe Docker smoke test is relevant for source changes too because app behavior. But Q3 recommended verify only on Docker-related files. To honor, keep verify only on docker/ci changes. But package changes affect Docker; include package files in docker filter too. Then package change triggers both backend jobs and verify job. Duplication but necessary. Is that okay? We said shared files trigger necessary checks. Yes.

Similarly `.nvmrc` affects Docker base image? Dockerfile probably uses node version. Let's read Dockerfile.

**Tool: read**

**Input:**

```json
{
  "path": "docker/Dockerfile"
}
```

Read file docker/Dockerfile, lines 1-66
1: # syntax=docker/dockerfile:1.7
2: ARG NODE_VERSION=24.21.0
3:
4: # base: workspace + native runtime library only. Manifests are copied before
5: # any source so only a lockfile change invalidates the dependency layers.
6: FROM node:${NODE_VERSION}-alpine AS base
7: WORKDIR /app
8: RUN apk add --no-cache openssl
9: COPY backend/package.json backend/package-lock.json ./
10: # Prisma generate needs a syntactically valid URL; no DB is contacted.
11: ENV DATABASE_URL=postgresql://build:build@localhost:5432/build?schema=public
12: 
13: # deps: full (dev + prod) install for compilation. npm tarballs live in a
14: # BuildKit cache mount, so a lockfile edit no longer re-downloads everything.
15: FROM base AS deps
16: RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci --no-audit --no-fund
17: 
18: # prisma: generate the client once for the full dependency tree. Only the
19: # schema is copied, so schema edits never invalidate the npm install above.
20: FROM deps AS prisma
21: COPY backend/prisma ./prisma
22: # Prisma downloads query/schema engines outside npm's cache; cache that too so
23: # the production-deps generation below reuses them instead of re-downloading.
24: RUN --mount=type=cache,target=/root/.cache/prisma npx prisma generate
25: 
26: # build: compile only the requested app with the full toolchain available.
27: FROM prisma AS build
28: COPY backend/ ./
29: ARG APP=core-service
30: RUN npx nest build ${APP}
31: 
32: # development: hot reload. The compose override bind-mounts source over /app
33: # and keeps node_modules in an anonymous volume seeded from this stage.
34: FROM prisma AS development
35: COPY backend/ ./
36: EXPOSE 3000
37: CMD ["npm", "run", "start:dev"]
38: 
39: # production-deps: direct prod-only install using the SAME npm cache mount.
40: # This replaces `npm prune --omit=dev`, which was the slowest single step:
41: # prune walks and unlinks ~545 packages (tens of thousands of files) in the
42: # overlay filesystem. Extracting the already-cached prod tarballs is faster,
43: # and the two installs can run concurrently because both start from `base`.
44: FROM base AS production-deps
45: RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci --omit=dev --no-audit --no-fund
46: # Reuse the client generated in the `prisma` stage instead of generating a
47: # second time (which re-downloaded engines and cost ~15s per build).
48: COPY --from=prisma /app/node_modules/.prisma /app/node_modules/.prisma
49: COPY --from=prisma /app/node_modules/@prisma/client /app/node_modules/@prisma/client
50: 
51: # production: minimal runtime image. No compiler, no dev tooling, no source.
52: FROM node:${NODE_VERSION}-alpine AS production
53: WORKDIR /app
54: ENV NODE_ENV=production
55: RUN apk add --no-cache openssl tini
56: COPY --from=production-deps --chown=node:node /app/node_modules ./node_modules
57: COPY --from=production-deps --chown=node:node /app/package.json ./package.json
58: COPY --from=build --chown=node:node /app/dist ./dist
59: # Schema + migrations are required at startup by `prisma migrate deploy`.
60: COPY --chown=node:node backend/prisma ./prisma
61: USER node
62: ARG APP=core-service
63: ENV APP=${APP}
64: EXPOSE 3000
65: ENTRYPOINT ["/sbin/tini", "--"]
66: CMD ["sh", "-c", "npm run prisma:migrate:deploy && node \"dist/${APP}/src/main.js\""]

---

## Assistant

_Thinking:_

Dockerfile hardcodes NODE_VERSION default 24.21.0 and copies package*.json and prisma. So package/lock/prisma changes affect Docker build. Include backend/package.json, backend/package-lock.json, backend/prisma/\*\*, backend/.nvmrc? .nvmrc doesn't affect Dockerfile (hardcoded), but setup-node uses it. Could include in backend filter. For docker filter, include package files and prisma. Also `backend/tsconfig*.json`, `nest-cli.json`, `eslint.config.mjs`, `.prettierrc` affect nest build inside Docker. Verify.sh runs build. Hmm.

Maybe simplest: define `backend` filter as all backend/**, `docker` filter as docker/** + .dockerignore + verify.sh + backend/package*.json + backend/prisma/\*\* + backend/tsconfig*.json + backend/nest-cli.json? This is getting complex. But okay.

Alternative: verify job condition `docker == true || ci == true || backend == true` and note that verify.sh re-runs code checks. But that defeats "run only relevant checks" partially, though Docker verification is relevant for source changes. Hmm.

Let's revisit user's recommendation Q3: "add conditional verify job that runs existing verify.sh unchanged (format, lint, build, unit tests, compose config, Docker smoke test) when Docker-related files change, rather than adding Docker checks to every code PR". So verify should not run on every code PR. Thus include in docker filter only files that affect Docker, including package/lock/prisma/tsconfig/nest-cli maybe. That's reasonable.

Need define filters with YAML anchors in inline string. dorny supports anchors. But to avoid complexity and potential parse issues, just list explicitly. Or put filters in `.github/filters.yml`? That would be a new file and would need to be included in `ci` or `backend` filter; "avoid duplicating workflow logic" maybe filters file is fine. But inline is simpler and self-contained.

Need think about patterns with picomatch and dot option true. Patterns:

- `backend/**` matches all under backend including dotfiles.
- `docker/**`
- `.dockerignore`
- `scripts/verification/verify.sh`
- `backend/package.json`
- `backend/package-lock.json`
- `backend/prisma/**`
- `backend/tsconfig*.json`
- `backend/nest-cli.json`
- `backend/.nvmrc`
- `backend/.prettierrc`
- `backend/eslint.config.mjs`

But many of these are already in `backend/**`. Duplication across filters is okay (a file can match multiple filters). For docker filter we can list subset explicitly. That means package.json change triggers backend and docker. Good.

- ci filter: `.github/workflows/**`, `scripts/github/protect-main.sh`, `.github/filters.yml` if we create (we won't). Maybe `.github/dependabot.yml`? Dependency config changes don't affect CI execution; skip.
- docs filter: `README.md`, `docs/**`, `prompts/**`, `.github/*.md`, `.github/ISSUE_TEMPLATE/**`, `.github/PULL_REQUEST_TEMPLATE.md`, `LICENSE` if exists? No LICENSE. Maybe `.github/SECURITY.md`, CODEOWNERS? CODEOWNERS isn't docs but doesn't affect app; could include in docs or ci? It affects PR reviews, not checks. Include in docs as non-code. Q6 said `.github/*.md` and templates; CODEOWNERS not md. Could leave unclassified — then no job runs, gate passes. That's fine, but pattern list should be complete. Maybe include `.github/CODEOWNERS` and `.github/dependabot.yml` in docs (non-app) to avoid silent unclassified. But dependabot config changes could affect future dependency updates; no check needed. Fine.

Need job conditions:

```
lint:
  needs: changes
  if: needs.changes.outputs.backend == 'true' || needs.changes.outputs.ci == 'true'
build: same
test: same
verify:
  needs: changes
  if: needs.changes.outputs.docker == 'true' || needs.changes.outputs.ci == 'true'
ci:
  needs: [changes, lint, build, test, verify]
  if: always()
```

Do we want test job if docker changed but backend not? verify.sh runs tests, so yes covered.

Need job names exactly `lint`, `build`, `test`, `verify`, `ci`, `changes`. Required check name `ci`. But note GitHub check names are job `name` or job id if no name. We'll set `name: ci` for gate. Other names lowercase.

Potential issue: branch protection required check `ci` — on push to main, gate runs. On PR, gate runs. Good.

Potential issue: if changes job fails (e.g., API error), gate needs changes result failure and fails. Good.

Potential issue: if a needed job is skipped, `needs.<job>.result == 'skipped'`, gate should accept. Our loop accepts anything except failure/cancelled. But what about `needs.<job>.result == 'failure'` and `always()`? Gate runs. Good.

Need ensure gate job has `permissions: contents: read` maybe inherited. Fine.

Need add `timeout-minutes` maybe not necessary but good.

Need update docs and script. Let's read README and PR template relevant lines.

**Tool: read**

**Input:**

```json
{
  "path": "README.md",
  "offset": 1,
  "limit": 210
}
```

Read file README.md, lines 1-192
1: # PayLink — DevOps foundation
2:
3: NestJS monorepo skeleton with a minimal `core-service`, PostgreSQL, Redis, an
4: optimized multi-stage Docker image, and GitHub Actions CI. No business logic is
5: included.
6:
7: ## Repository layout
8:
9: `text
10: backend/
11:   apps/
12:     core-service/            # only app that boots; GET /health lives here
13:     biller-integration-hub/  # compile-only stub
14:     reconciliation-service/  # compile-only stub
15:   libs/                      # placeholder shared libraries
16:   prisma/                    # schema + committed initial migration
17:   test/unit/                 # health endpoint unit test
18:   package.json               # all backend scripts and dependencies
19: docker/                      # Dockerfile + compose files
20: scripts/verification/        # verify.sh
21: scripts/github/              # protect-main.sh
22: docs/, prompts/              # design documents (excluded from image context)
23: `
24:
25: `backend/apps/core-service/src/` contains `config/`, `health/`,
26: `infrastructure/` and the seven subsystem placeholders. Empty directories keep
27: `.gitkeep` files.
28:
29: ## Local setup
30:
31: Prerequisites: Node **24.21.0** (see `backend/.nvmrc`) and npm. All npm commands
32: run from `backend/`.
33:
34: `bash
35: cd backend
36: cp .env.example .env
37: npm ci
38: npm run prisma:generate
39: npm run prisma:migrate:dev       # needs a running Postgres from .env
40: npm run start:dev                # core-service with tsx watch
41: `
42:
43: `GET http://localhost:3000/health` returns `{"status":"ok"}` without touching
44: external services. `GET /health/ready` checks PostgreSQL and Redis and returns
45: HTTP 503 when either is unavailable.
46:
47: The `.env` file is gitignored. `.env.example` contains development-only values.
48:
49: If Prisma cannot detect OpenSSL on your host (for example on NixOS), generate the
50: client inside the pinned Node image instead:
51:
52: `bash
53: cd backend
54: docker run --rm -v "$PWD":/app -w /app \
55:   -e DATABASE_URL='postgresql://build:build@localhost:5432/build?schema=public' \
56:   node:24-alpine sh -c 'apk add --no-cache openssl >/dev/null && npx prisma generate'
57: `
58:
59: ## Docker
60:
61: The compose file lives in `docker/`, uses the repository root as build context,
62: and places all three services on the named `paylink-net` bridge network. Service
63: names (`postgres`, `redis`, `core-service`) resolve on that network.
64:
65: `bash
66: # inspect the resolved config / network
67: docker compose -f docker/docker-compose.yml config
68: docker network inspect paylink-net
69: 
70: # production-style stack (builds image, runs migrations at startup)
71: docker compose -f docker/docker-compose.yml up --build -d
72: docker compose -f docker/docker-compose.yml logs -f core-service
73: 
74: # tear down (volumes included)
75: docker compose -f docker/docker-compose.yml down -v
76: `
77:
78: Hot-reload development stack (bind mount + `tsx watch`, no rebuild on source edit):
79:
80: `bash
81: docker compose -f docker/docker-compose.yml -f docker/docker-compose.override.yml up --build
82: `
83:
84: Because `-f` is used, the override file is **not** loaded implicitly — pass it
85: explicitly as shown.
86:
87: ### Rebuild / restart only the app
88:
89: `--no-deps` is the key flag: it prevents Compose from recreating Postgres or
90: Redis when you rebuild or restart the application.
91:
92: `bash
93: COMPOSE='docker compose -f docker/docker-compose.yml'
94: 
95: # rebuild + recreate only core-service; DB and cache keep running
96: $COMPOSE up -d --no-deps --build core-service
97: 
98: # restart only core-service (no rebuild)
99: $COMPOSE restart core-service
100: 
101: # recreate only core-service without rebuilding
102: $COMPOSE up -d --no-deps --force-recreate core-service
103: 
104: # stop/start infrastructure if needed
105: $COMPOSE stop postgres redis
106: $COMPOSE start postgres redis
107: 
108: # follow only one service
109: $COMPOSE logs -f core-service
110: `
111:
112: ## Testing and CI
113:
114: Run from `backend/`:
115:
116: `bash
117: npm run format:check
118: npm run lint
119: npm run build
120: npm test
121: npm run test:cov
122: `
123:
124: From the repository root:
125:
126: `bash
127: ./scripts/verification/verify.sh
128: `
129:
130: `verify.sh` runs format, lint, build and unit tests, validates the compose file,
131: and — when a Docker daemon is available — starts the stack and polls
132: `/health/ready` before tearing it down.
133:
134: `.github/workflows/ci.yml` runs on **every push and pull request**. It checks out
135: the repo, sets up Node from `backend/.nvmrc` with `backend/package-lock.json`
136: as the npm cache key, then runs `npm ci` → Prisma generate → format check →
137: lint → build all three apps → Jest, all with `working-directory: backend`. The
138: job is named `build`, which is the status check referenced by branch protection.
139:
140: ## Branch protection
141:
142: See [`.github/CONTRIBUTING.md`](.github/CONTRIBUTING.md) for the exact GitHub
143: Settings steps and `scripts/github/protect-main.sh` for the CLI equivalent.
144: Protection is **not** active until an admin applies it in GitHub and verifies
145: it there.
146:
147: ## Benchmarking the Docker changes
148:
149: `bash
150: COMPOSE='docker compose -f docker/docker-compose.yml'
151: 
152: # 0. guaranteed cold build (clears ALL builder caches -- expensive, run once)
153: docker builder prune -af
154: /usr/bin/time -f 'cold build: %e s' $COMPOSE build core-service
155: 
156: # 1. warm cache hit, no source change
157: /usr/bin/time -f 'cache-hit build: %e s' $COMPOSE build core-service
158: 
159: # 2. source-only change: only COPY backend/ + nest build should re-run
160: printf '\n// cache probe\n' >> backend/apps/core-service/src/main.ts
161: /usr/bin/time -f 'source-change build: %e s' $COMPOSE build core-service
162: sed -i '$ d' backend/apps/core-service/src/main.ts
163: 
164: # verify which steps were cached
165: $COMPOSE build --progress=plain core-service 2>&1 \
166:   | grep -E 'npm ci|npm prune|prisma generate|nest build|CACHED'
167: `
168:
169: Expected cache-hit output: `npm ci`, `npm ci --omit=dev`, `npx prisma generate`
170: and `nest build` all show `CACHED`; only metadata/copy checks run.
171:
172: Measure container startup separately from image build:
173:
174: `bash
175: $COMPOSE up -d --no-deps --force-recreate core-service
176: /usr/bin/time -f 'time to ready: %e s' sh -c \
177:   'until curl -fs http://localhost:3000/health/ready >/dev/null; do sleep 0.2; done'
178: docker inspect --format 'started={{.State.StartedAt}} health={{.State.Health.Status}}' \
179:   paylink-core-service-1
180: `
181:
182: ## Verification checklist
183:
184: | Command | Expected result |
185: | --- | --- |
186: | `cd backend && npm ci` | Clean install from `package-lock.json` |
187: | `npm run format:check` / `npm run lint` / `npm run build` / `npm test` | All pass |
188: | `docker compose -f docker/docker-compose.yml config --quiet` | Valid compose config |
189: | `docker network inspect paylink-net` | Named network with three attached services |
190: | `./scripts/verification/verify.sh` | All checks pass; `/health/ready` becomes healthy |
191: | `$COMPOSE up -d --no-deps --build core-service` | App rebuilt; Postgres/Redis status unchanged |
192: | Push to any branch / open a PR | CI workflow starts and reports the `build` check |

**Tool: read**

**Input:**

```json
{
  "path": ".github/PULL_REQUEST_TEMPLATE.md"
}
```

Read file .github/PULL_REQUEST_TEMPLATE.md, lines 1-12
1: ## Summary
2:
3: <!-- What changed and why? -->
4:
5: ## Checklist
6:
7: - [ ] `npm run lint` passes
8: - [ ] `npm run build` passes
9: - [ ] `npm test` passes
10: - [ ] `./scripts/verification/verify.sh` passes when Docker is available
11: - [ ] No `.env`, credentials, or build artifacts are committed
12: - [ ] The CI `build` check is green

**Tool: read**

**Input:**

```json
{
  "path": ".github/dependabot.yml"
}
```

Read file .github/dependabot.yml, lines 1-13
1: version: 2
2: updates:
3: - package-ecosystem: npm
4: directory: '/'
5: schedule:
6: interval: weekly
7: open-pull-requests-limit: 5
8:
9: - package-ecosystem: github-actions
10: directory: '/'
11: schedule:
12: interval: weekly
13: open-pull-requests-limit: 5

---

## Assistant

_Thinking:_

Need update README lines 134-138 and 192. Also line 20? fine. Need maybe add section describing path filters. Output requirement #2-5: final explanation.

Need implement files. Let's draft workflow carefully.

Potential issue with composite action and `defaults` removal: `env` at workflow level still applies to composite steps? Let's set env inside composite to be safe.

Workflow:

```
name: CI

on:
  push:
  pull_request:

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

env:
  DATABASE_URL: postgresql://ci:ci@localhost:5432/ci?schema=public
  REDIS_URL: redis://localhost:6379

jobs:
  changes:
    name: changes
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
      pull-requests: read
    outputs:
      backend: ${{ steps.filter.outputs.backend }}
      docker: ${{ steps.filter.outputs.docker }}
      ci: ${{ steps.filter.outputs.ci }}
      docs: ${{ steps.filter.outputs.docs }}
    steps:
      - name: Check out repository
        uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - name: Detect changed files
        id: filter
        uses: dorny/paths-filter@v4
        with:
          base: ${{ github.ref }}
          filters: |
            backend:
              - 'backend/**'
            docker:
              - 'docker/**'
              - '.dockerignore'
              - 'scripts/verification/verify.sh'
              - 'backend/package.json'
              - 'backend/package-lock.json'
              - 'backend/prisma/**'
              - 'backend/tsconfig*.json'
              - 'backend/nest-cli.json'
            ci:
              - '.github/workflows/**'
              - 'scripts/github/protect-main.sh'
            docs:
              - 'README.md'
              - 'docs/**'
              - 'prompts/**'
              - '.github/*.md'
              - '.github/ISSUE_TEMPLATE/**'
              - '.github/CODEOWNERS'
              - '.github/dependabot.yml'

  lint:
    name: lint
    needs: changes
    if: ${{ needs.changes.outputs.backend == 'true' || needs.changes.outputs.ci == 'true' }}
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: Set up backend
        uses: ./.github/actions/setup-backend
      - name: Check formatting
        working-directory: backend
        run: npm run format:check
      - name: Lint
        working-directory: backend
        run: npm run lint

  build:
    name: build
    needs: changes
    if: ...
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses setup
      - name: Build all NestJS apps
        working-directory: backend
        run: npm run build

  test:
    name: test
    needs: changes
    if: ...
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses setup
      - name: Test
        working-directory: backend
        run: npm test -- --runInBand

  verify:
    name: verify
    needs: changes
    if: ${{ needs.changes.outputs.docker == 'true' || needs.changes.outputs.ci == 'true' }}
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - name: Set up backend
        uses: ./.github/actions/setup-backend
      - name: Run verification script
        run: ./scripts/verification/verify.sh

  ci:
    name: ci
    needs: [changes, lint, build, test, verify]
    if: ${{ always() }}
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: Check required job results
        env:
          CHANGES: ${{ needs.changes.result }}
          LINT: ${{ needs.lint.result }}
          BUILD: ${{ needs.build.result }}
          TEST: ${{ needs.test.result }}
          VERIFY: ${{ needs.verify.result }}
          BACKEND: ${{ needs.changes.outputs.backend }}
          DOCKER: ${{ needs.changes.outputs.docker }}
          CI_CHANGED: ${{ needs.changes.outputs.ci }}
          DOCS: ${{ needs.changes.outputs.docs }}
        run: |
          printf 'changed: backend=%s docker=%s ci=%s docs=%s\n' "$BACKEND" "$DOCKER" "$CI_CHANGED" "$DOCS"
          for result in "$CHANGES" "$LINT" "$BUILD" "$TEST" "$VERIFY"; do
            if [ "$result" = "failure" ] || [ "$result" = "cancelled" ]; then
              echo "A required CI job did not pass: $result" >&2
              exit 1
            fi
          done
          echo "All applicable CI jobs passed."
```

Need verify job: setup-backend composite checks out repo and installs deps + prisma generate. verify.sh runs format/lint/build/test again; installed deps needed. Good. But verify.sh uses `node -e fetch(...)` to poll health; Node version from setup-node available. Good. Docker daemon available on ubuntu-latest. Good.

Potential issue: `base: ${{ github.ref }}` on PR event: docs says base ignored unless token empty. We pass token default. Fine. On PR, paths-filter uses API. Good.

Potential issue: `fetch-depth: 0` in changes job on PR from fork: checkout checks out merge ref by default; paths-filter ignores checkout for PR and uses API. Fine.

Potential issue: gate job `needs.changes.outputs.*` when changes job failed? Outputs empty; printf shows empty. Fine.

Potential issue: `if: always()` means gate runs even if changes job cancelled? Then results include cancelled, loop fails. Good.

Potential issue: `needs.*.result` for skipped jobs is `skipped`, loop accepts. Good.

Potential issue: `ci` job name conflicts with workflow name? Fine.

Potential issue: required status check name `ci` — GitHub uses job `name` if set. We set name: ci. Good.

Potential issue: old `build` check no longer reported; branch protection must be updated. We'll update script/docs. Need maybe keep a job named `build` for compatibility? We have `build` job conditional; if backend unchanged, it reports skipped, not success. Branch protection requiring `build` would see skipped; might be considered success? But we explicitly change to `ci`. Good.

Need composite action file. Write it.

Need consider action `actions/setup-node@v7` with `cache: npm` and `cache-dependency-path: backend/package-lock.json`. In composite action, `working-directory`? We'll `cd backend` in run steps. `node-version-file: backend/.nvmrc` path relative to workspace root; composite action default working dir is workspace root. Good.

```
name: Setup backend
description: Check out the repository and prepare the Node backend for CI checks.
runs:
  using: composite
  steps:
    - name: Check out repository
      uses: actions/checkout@v7
    - name: Set up Node.js
      uses: actions/setup-node@v7
      with:
        node-version-file: backend/.nvmrc
        cache: npm
        cache-dependency-path: backend/package-lock.json
    - name: Install dependencies from lockfile
      shell: bash
      env:
        DATABASE_URL: ...
      run: |
        cd backend
        npm ci
    - name: Generate Prisma client
      shell: bash
      env:
        DATABASE_URL: ...
      run: |
        cd backend
        npm run prisma:generate
```

Do we need REDIS_URL in composite? Not for install/generate. Mesh workflow env has REDIS_URL. Fine.

Need maybe add `.github/actions/setup-backend/action.yml` to ci filter? It affects all jobs; include in ci filter: `.github/actions/**`. Yes! Since composite action changes affect all jobs. Add to ci filter. Good.

Also `.github/workflows/**` includes ci.yml. Good.

Need update filters docs: ci includes `.github/actions/**`.

Need maybe include `scripts/verification/verify.sh` in ci filter too? It's already docker filter; verify job runs if docker true or ci true. If verify.sh changes, docker true. Fine.

Need update protect-main.sh contexts to ci. Also maybe echo message "The ci check must have run...".

Need update CONTRIBUTING lines. Need use edit targeted.

Need update README lines 134-138 with new description and line 192. Maybe add a short table of filters? Output #3 in final answer, but docs could include. Keep minimal.

Need update PR template line 12.

Need maybe update `.github/CONTRIBUTING.md` check name references.

Let's implement with write/edit. Use write for new files, edit for existing. Need be careful no plan file. Let's do parallel writes? write new workflow and composite action; then edits. Independent, can parallel. But edit workflow existing with write (complete replace) okay. Let's do.

**Tool: write**

**Input:**

```json
{
  "path": ".github/workflows/ci.yml",
  "content": "name: CI\n\non:\n  push:\n  pull_request:\n\npermissions:\n  contents: read\n\nconcurrency:\n  group: ci-${{ github.ref }}\n  cancel-in-progress: true\n\nenv:\n  # Prisma generate needs a syntactically valid URL but does not contact the DB.\n  DATABASE_URL: postgresql://ci:ci@localhost:5432/ci?schema=public\n  REDIS_URL: redis://localhost:6379\n\njobs:\n  changes:\n    name: changes\n    runs-on: ubuntu-latest\n    timeout-minutes: 5\n    permissions:\n      contents: read\n      pull-requests: read\n    outputs:\n      backend: ${{ steps.filter.outputs.backend }}\n      docker: ${{ steps.filter.outputs.docker }}\n      ci: ${{ steps.filter.outputs.ci }}\n      docs: ${{ steps.filter.outputs.docs }}\n    steps:\n      - name: Check out repository\n        uses: actions/checkout@v7\n        with:\n          fetch-depth: 0\n\n      - name: Detect changed files\n        id: filter\n        uses: dorny/paths-filter@v4\n        with:\n          # On pull_request this is ignored and the PR base is used.\n          # On push it compares with the previous commit on that branch.\n          base: ${{ github.ref }}\n          filters: |\n            backend:\n              - 'backend/**'\n            docker:\n              - 'docker/**'\n              - '.dockerignore'\n              - 'scripts/verification/verify.sh'\n              - 'backend/package.json'\n              - 'backend/package-lock.json'\n              - 'backend/prisma/**'\n              - 'backend/tsconfig*.json'\n              - 'backend/nest-cli.json'\n            ci:\n              - '.github/workflows/**'\n              - '.github/actions/**'\n              - 'scripts/github/protect-main.sh'\n            docs:\n              - 'README.md'\n              - 'docs/**'\n              - 'prompts/**'\n              - '.github/*.md'\n              - '.github/ISSUE_TEMPLATE/**'\n              - '.github/CODEOWNERS'\n              - '.github/dependabot.yml'\n\n  lint:\n    name: lint\n    needs: changes\n    if: ${{ needs.changes.outputs.backend == 'true' || needs.changes.outputs.ci == 'true' }}\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    steps:\n      - name: Set up backend\n        uses: ./.github/actions/setup-backend\n\n      - name: Check formatting\n        working-directory: backend\n        run: npm run format:check\n\n      - name: Lint\n        working-directory: backend\n        run: npm run lint\n\n  build:\n    name: build\n    needs: changes\n    if: ${{ needs.changes.outputs.backend == 'true' || needs.changes.outputs.ci == 'true' }}\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    steps:\n      - name: Set up backend\n        uses: ./.github/actions/setup-backend\n\n      - name: Build all NestJS apps\n        working-directory: backend\n        run: npm run build\n\n  test:\n    name: test\n    needs: changes\n    if: ${{ needs.changes.outputs.backend == 'true' || needs.changes.outputs.ci == 'true' }}\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    steps:\n      - name: Set up backend\n        uses: ./.github/actions/setup-backend\n\n      - name: Test\n        working-directory: backend\n        run: npm test -- --runInBand\n\n  verify:\n    name: verify\n    needs: changes\n    if: ${{ needs.changes.outputs.docker == 'true' || needs.changes.outputs.ci == 'true' }}\n    runs-on: ubuntu-latest\n    timeout-minutes: 20\n    steps:\n      - name: Set up backend\n        uses: ./.github/actions/setup-backend\n\n      - name: Run verification script\n        run: ./scripts/verification/verify.sh\n\n  # Single stable required check. Conditional jobs report \"skipped\" when not\n  # applicable, so this gate keeps branch protection compatible with filtering.\n  ci:\n    name: ci\n    needs: [changes, lint, build, test, verify]\n    if: ${{ always() }}\n    runs-on: ubuntu-latest\n    timeout-minutes: 5\n    steps:\n      - name: Check required job results\n        env:\n          CHANGES_RESULT: ${{ needs.changes.result }}\n          LINT_RESULT: ${{ needs.lint.result }}\n          BUILD_RESULT: ${{ needs.build.result }}\n          TEST_RESULT: ${{ needs.test.result }}\n          VERIFY_RESULT: ${{ needs.verify.result }}\n          BACKEND_CHANGED: ${{ needs.changes.outputs.backend }}\n          DOCKER_CHANGED: ${{ needs.changes.outputs.docker }}\n          CI_CHANGED: ${{ needs.changes.outputs.ci }}\n          DOCS_CHANGED: ${{ needs.changes.outputs.docs }}\n        run: |\n          printf 'changed: backend=%s docker=%s ci=%s docs=%s\\n' \\\n            \"$BACKEND_CHANGED\" \"$DOCKER_CHANGED\" \"$CI_CHANGED\" \"$DOCS_CHANGED\"\n          for result in \"$CHANGES_RESULT\" \"$LINT_RESULT\" \"$BUILD_RESULT\" \"$TEST_RESULT\" \"$VERIFY_RESULT\"; do\n            if [ \"$result\" = \"failure\" ] || [ \"$result\" = \"cancelled\" ]; then\n              echo \"A required CI job did not pass: $result\" >&2\n              exit 1\n            fi\n          done\n          echo 'All applicable CI jobs passed.'\n"
}
```

Wrote file successfully: .github/workflows/ci.yml

**Tool: write**

**Input:**

```json
{
  "path": ".github/actions/setup-backend/action.yml",
  "content": "name: Set up backend\ndescription: Check out the repository and prepare the Node backend for CI checks.\n\nruns:\n  using: composite\n  steps:\n    - name: Check out repository\n      uses: actions/checkout@v7\n\n    - name: Set up Node.js\n      uses: actions/setup-node@v7\n      with:\n        node-version-file: backend/.nvmrc\n        cache: npm\n        cache-dependency-path: backend/package-lock.json\n\n    - name: Install dependencies from lockfile\n      shell: bash\n      env:\n        DATABASE_URL: postgresql://ci:ci@localhost:5432/ci?schema=public\n      run: |\n        cd backend\n        npm ci\n\n    - name: Generate Prisma client\n      shell: bash\n      env:\n        DATABASE_URL: postgresql://ci:ci@localhost:5432/ci?schema=public\n      run: |\n        cd backend\n        npm run prisma:generate\n"
}
```

Created file successfully: .github/actions/setup-backend/action.yml

---

## Assistant

_Thinking:_

Now edits to script/docs. Use multi-edit parallel? Edits to different files independent. Need precise oldStrings.

protect-main.sh:

- `"contexts": ["build"]` → `"contexts": ["ci"]`
- echo line `The "build" check must have run...` → `ci`.

CONTRIBUTING:

- line 8: "The CI job named `build` must pass" → `ci`
- line 20: `(the `build` check must exist ...)` → `ci`
- line 28: "named `build`." → `ci`
  Maybe line 9? no.

README:

- lines 134-138 rewrite.
- line 192 rewrite.

PR template line 12.

Let's do edits.

**Tool: edit**

**Input:**

```json
{
  "path": "scripts/github/protect-main.sh",
  "oldString": "    \"contexts\": [\"build\"]",
  "newString": "    \"contexts\": [\"ci\"]"
}
```

Edited scripts/github/protect-main.sh (1 replacement)

**Tool: edit**

**Input:**

```json
{
  "path": "scripts/github/protect-main.sh",
  "oldString": "echo 'The \"build\" check must have run at least once on main before it can be required.'",
  "newString": "echo 'The \"ci\" check must have run at least once on main before it can be required.'"
}
```

Edited scripts/github/protect-main.sh (1 replacement)

**Tool: edit**

**Input:**

```json
{
  "path": ".github/CONTRIBUTING.md",
  "oldString": "4. Open a pull request into `main`. The CI job named `build` must pass and at least",
  "newString": "4. Open a pull request into `main`. The CI job named `ci` must pass and at least"
}
```

Edited .github/CONTRIBUTING.md (1 replacement)

**Tool: edit**

**Input:**

```json
{
  "path": ".github/CONTRIBUTING.md",
  "oldString": "   once on `main` (the `build` check must exist before it can be required).",
  "newString": "   once on `main` (the `ci` check must exist before it can be required)."
}
```

Edited .github/CONTRIBUTING.md (1 replacement)

**Tool: edit**

**Input:**

```json
{
  "path": ".github/CONTRIBUTING.md",
  "oldString": "9. Search for and add the status check named `build`.",
  "newString": "9. Search for and add the status check named `ci`."
}
```

Edited .github/CONTRIBUTING.md (1 replacement)

**Tool: edit**

**Input:**

```json
{
  "path": ".github/PULL_REQUEST_TEMPLATE.md",
  "oldString": "- [ ] The CI `build` check is green",
  "newString": "- [ ] The CI `ci` check is green"
}
```

Edited .github/PULL_REQUEST_TEMPLATE.md (1 replacement)

---

## Assistant

_Thinking:_

Now README edits. Need replace paragraph lines 134-138. Use exact text. And line 192.

**Tool: edit**

**Input:**

```json
{
  "path": "README.md",
  "oldString": "`.github/workflows/ci.yml` runs on **every push and pull request**. It checks out\nthe repo, sets up Node from `backend/.nvmrc` with `backend/package-lock.json`\nas the npm cache key, then runs `npm ci` → Prisma generate → format check →\nlint → build all three apps → Jest, all with `working-directory: backend`. The\njob is named `build`, which is the status check referenced by branch protection.",
  "newString": "`.github/workflows/ci.yml` runs on **every push and pull request**. A `changes`\njob uses `dorny/paths-filter` to detect touched areas, then `lint`, `build`,\n`test` and `verify` run only when their area changed. All job setup lives in the\nreusable `.github/actions/setup-backend` composite action. The always-running\n`ci` job is the single status check referenced by branch protection; it fails if\nany applicable check failed and passes when checks were skipped (for example on\na documentation-only change)."
}
```

Edited README.md (1 replacement)

---

## Assistant

**Tool: edit**

**Input:**

```json
{
  "path": "README.md",
  "oldString": "| Push to any branch / open a PR | CI workflow starts and reports the `build` check |",
  "newString": "| Push to any branch / open a PR | CI workflow starts and reports the `ci` check |"
}
```

Edited README.md (1 replacement)

---

## Assistant

_Thinking:_

Need verify workflow syntax and logic. Need run actionlint if available. Check. Also maybe run yamllint? Let's see. Use shell command `command -v actionlint` etc. Also validate YAML parse with python? We can run `ruby -e`? Use python3 yaml if available. Need also check git diff. Also maybe test paths-filter patterns locally using a script? Could use npx? No network maybe. Need at least actionlint. Let's check.

**Tool: shell**

**Input:**

```json
{
  "command": "command -v actionlint || true; command -v yamllint || true; python3 -c 'import yaml; print(\"pyyaml available\")' 2>/dev/null || true"
}
```

(no output)

**Tool: shell**

**Input:**

```json
{
  "command": "git diff --stat && git status --short"
}
```

.github/CONTRIBUTING.md | 6 +-
.github/PULL_REQUEST_TEMPLATE.md | 2 +-
.github/workflows/ci.yml | 136 ++++++++++++++++++++++++++++++++++-----
README.md | 14 ++--
scripts/github/protect-main.sh | 4 +-
5 files changed, 134 insertions(+), 28 deletions(-)
M .github/CONTRIBUTING.md
M .github/PULL_REQUEST_TEMPLATE.md
M .github/workflows/ci.yml
M README.md
M scripts/github/protect-main.sh
?? .github/actions/
?? backend/test/integration/

---

## Assistant

_Thinking:_

No actionlint/yamllint/pyyaml. Need verify YAML another way. Could use node with js-yaml? Check node_modules maybe has yaml package (eslint etc). `backend/node_modules` likely has `yaml` or `js-yaml`. Let's check.

**Tool: shell**

**Input:**

```json
{
  "command": "ls backend/node_modules | grep -E '^(yaml|js-yaml)$' || true"
}
```

js-yaml

---

## Assistant

_Thinking:_

Can use node to parse both YAML files. Need also perhaps simulate expressions? We can run actionlint via npx? Might need network; avoid. Could use `npx --no-install actionlint` not installed. Maybe install actionlint? No need. But could use `go`? Not.

Let's parse YAML with js-yaml. Also need validate that GitHub Actions expressions inside strings don't break parse. `on:` key in YAML may parse as boolean true with js-yaml default schema? js-yaml 4 uses YAML 1.2? Actually `on` is string in YAML 1.2. Fine.

Need maybe check for duplicate keys? js-yaml might allow? Use `json: true`? Could detect duplicate keys with custom schema? Not necessary.

Let's run node parse and print job keys. Also maybe run `git diff` to review.

**Tool: shell**

**Input:**

```json
{
  "command": "node -e \"const yaml=require('./backend/node_modules/js-yaml'); const fs=require('fs'); for (const f of ['.github/workflows/ci.yml','.github/actions/setup-backend/action.yml']) { const doc=yaml.load(fs.readFileSync(f,'utf8')); console.log(f, Object.keys(doc)); if(doc.jobs) console.log('jobs:', Object.keys(doc.jobs)); }\""
}
```

.github/workflows/ci.yml [ 'name', 'on', 'permissions', 'concurrency', 'env', 'jobs' ]
jobs: [ 'changes', 'lint', 'build', 'test', 'verify', 'ci' ]
.github/actions/setup-backend/action.yml [ 'name', 'description', 'runs' ]

**Tool: shell**

**Input:**

```json
{
  "command": "git diff -- .github/workflows/ci.yml"
}
```

diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml
index b147fd1..192b4b5 100644
--- a/.github/workflows/ci.yml
+++ b/.github/workflows/ci.yml
@@ -11,44 +11,148 @@ concurrency:
group: ci-${{ github.ref }}
cancel-in-progress: true

-defaults:

- run:
- working-directory: backend
- env:

  # Prisma generate needs a syntactically valid URL but does not contact the DB.

  DATABASE_URL: postgresql://ci:ci@localhost:5432/ci?schema=public
  REDIS_URL: redis://localhost:6379

  jobs:

- build:
- name: build

* changes:
* name: changes
  runs-on: ubuntu-latest
* timeout-minutes: 5
* permissions:
*      contents: read
*      pull-requests: read
* outputs:
*      backend: ${{ steps.filter.outputs.backend }}
*      docker: ${{ steps.filter.outputs.docker }}
*      ci: ${{ steps.filter.outputs.ci }}
*      docs: ${{ steps.filter.outputs.docs }}
  steps: - name: Check out repository
  uses: actions/checkout@v7

-
-      - name: Set up Node.js
-        uses: actions/setup-node@v4
         with:
-          node-version-file: backend/.nvmrc
-          cache: npm
-          cache-dependency-path: backend/package-lock.json

*          fetch-depth: 0

-      - name: Install dependencies from lockfile
-        run: npm ci

*      - name: Detect changed files
*        id: filter
*        uses: dorny/paths-filter@v4
*        with:
*          # On pull_request this is ignored and the PR base is used.
*          # On push it compares with the previous commit on that branch.
*          base: ${{ github.ref }}
*          filters: |
*            backend:
*              - 'backend/**'
*            docker:
*              - 'docker/**'
*              - '.dockerignore'
*              - 'scripts/verification/verify.sh'
*              - 'backend/package.json'
*              - 'backend/package-lock.json'
*              - 'backend/prisma/**'
*              - 'backend/tsconfig*.json'
*              - 'backend/nest-cli.json'
*            ci:
*              - '.github/workflows/**'
*              - '.github/actions/**'
*              - 'scripts/github/protect-main.sh'
*            docs:
*              - 'README.md'
*              - 'docs/**'
*              - 'prompts/**'
*              - '.github/*.md'
*              - '.github/ISSUE_TEMPLATE/**'
*              - '.github/CODEOWNERS'
*              - '.github/dependabot.yml'

-      - name: Generate Prisma client
-        run: npm run prisma:generate

* lint:
* name: lint
* needs: changes
* if: ${{ needs.changes.outputs.backend == 'true' || needs.changes.outputs.ci == 'true' }}
* runs-on: ubuntu-latest
* timeout-minutes: 10
* steps:
*      - name: Set up backend
*        uses: ./.github/actions/setup-backend

       - name: Check formatting

*        working-directory: backend
         run: npm run format:check

       - name: Lint

*        working-directory: backend
         run: npm run lint

* build:
* name: build
* needs: changes
* if: ${{ needs.changes.outputs.backend == 'true' || needs.changes.outputs.ci == 'true' }}
* runs-on: ubuntu-latest
* timeout-minutes: 10
* steps:
*      - name: Set up backend
*        uses: ./.github/actions/setup-backend
*       - name: Build all NestJS apps
*        working-directory: backend
         run: npm run build

* test:
* name: test
* needs: changes
* if: ${{ needs.changes.outputs.backend == 'true' || needs.changes.outputs.ci == 'true' }}
* runs-on: ubuntu-latest
* timeout-minutes: 10
* steps:
*      - name: Set up backend
*        uses: ./.github/actions/setup-backend
*       - name: Test
*        working-directory: backend
         run: npm test -- --runInBand
*
* verify:
* name: verify
* needs: changes
* if: ${{ needs.changes.outputs.docker == 'true' || needs.changes.outputs.ci == 'true' }}
* runs-on: ubuntu-latest
* timeout-minutes: 20
* steps:
*      - name: Set up backend
*        uses: ./.github/actions/setup-backend
*
*      - name: Run verification script
*        run: ./scripts/verification/verify.sh
*
* # Single stable required check. Conditional jobs report "skipped" when not
* # applicable, so this gate keeps branch protection compatible with filtering.
* ci:
* name: ci
* needs: [changes, lint, build, test, verify]
* if: ${{ always() }}
* runs-on: ubuntu-latest
* timeout-minutes: 5
* steps:
*      - name: Check required job results
*        env:
*          CHANGES_RESULT: ${{ needs.changes.result }}
*          LINT_RESULT: ${{ needs.lint.result }}
*          BUILD_RESULT: ${{ needs.build.result }}
*          TEST_RESULT: ${{ needs.test.result }}
*          VERIFY_RESULT: ${{ needs.verify.result }}
*          BACKEND_CHANGED: ${{ needs.changes.outputs.backend }}
*          DOCKER_CHANGED: ${{ needs.changes.outputs.docker }}
*          CI_CHANGED: ${{ needs.changes.outputs.ci }}
*          DOCS_CHANGED: ${{ needs.changes.outputs.docs }}
*        run: |
*          printf 'changed: backend=%s docker=%s ci=%s docs=%s\n' \
*            "$BACKEND_CHANGED" "$DOCKER_CHANGED" "$CI_CHANGED" "$DOCS_CHANGED"
*          for result in "$CHANGES_RESULT" "$LINT_RESULT" "$BUILD_RESULT" "$TEST_RESULT" "$VERIFY_RESULT"; do
*            if [ "$result" = "failure" ] || [ "$result" = "cancelled" ]; then
*              echo "A required CI job did not pass: $result" >&2
*              exit 1
*            fi
*          done
*          echo 'All applicable CI jobs passed.'

---

## Assistant

_Thinking:_

Need consider correctness of `base: ${{ github.ref }}` with `pull_request` events. Docs: ignored unless token empty. Fine. But what about PR event and checkout fetch-depth 0; no issue.

Need consider "changes to application source code must trigger relevant tests, linting, and build checks." backend/\*\* triggers lint/build/test. Good.

"Ensure shared files trigger necessary checks": package.json/lock etc in backend/** triggers code checks; also listed in docker filter triggers verify. Good. Config files? `backend/tsconfig*.json`, nest-cli, prisma, .nvmrc, .prettierrc, eslint config all under backend/**. Good. Root `.dockerignore`, docker files trigger verify. `.github/workflows/**` and composite action trigger all code jobs and verify. Good. `.github/dependabot.yml` in docs filter -> no checks; is that okay? It's a config file but not affecting app. Fine.

"Changes to documentation only should not trigger unnecessary application checks": docs-only → backend/docker/ci false, all jobs skipped, gate passes. Good.

"Preserve Docker-based verification behavior": verify.sh unchanged and now invoked in CI on docker changes. Good.

"Workflow works for both pull_request and push": yes. But there is subtlety: on `push` to a feature branch, `base: ${{ github.ref }}` is the same branch; paths-filter detects against most recent commit before the push. Good. On `push` to main, same. On `pull_request`, base ignored. Good.

"Use maintained versions": checkout v7, setup-node v7, paths-filter v4. Good.

Potential issue: Composite action `actions/setup-node@v7` with `cache: npm` and `cache-dependency-path` but no `packageManager` field in package.json; v7 caching with explicit `cache: npm` should work. Good.

Potential issue: `npm ci` in composite action on PR from fork: checkout token read-only; fine.

Potential issue: verify.sh uses `docker compose up --build -d` and trap `docker compose down -v`; on GitHub runner, `docker info` true. Good. It also uses `node -e fetch` — Node 24 has global fetch. Good.

Potential issue: gate job `if: always()` means it runs even if `changes` job itself fails, and its `needs.changes.outputs.*` may be empty. Fine.

Potential issue: Are `needs.<job>.result` values available when job is skipped due to `if`? Yes, `skipped`. Good.

Potential issue: GitHub expression `${{ needs.changes.outputs.backend == 'true' || ... }}` with `always`? Fine.

Potential issue: job naming `ci` and workflow name `CI` — required status check context will be "ci" (job name). Good.

Potential issue: If someone changes `.github/workflows/ci.yml` only, ci filter true → lint/build/test/verify all run. Good.

Need maybe add a "filters" section to docs? Not required but output requirement #3 can be in final answer. Might be useful to add to CONTRIBUTING or README. But concise. Could add a short table in README under Testing and CI. Should we? It helps maintainability and documents patterns. The user asked output list; final answer can include. But repository docs should reflect. Maybe add table to README after paragraph. Let's consider. It would be useful. But not strictly necessary. Could add a small table mapping job to patterns. Need avoid over-scope. I think add to README under Testing and CI: a table with Job / Runs when / Patterns. This directly satisfies output #3 in repo. Let's do it. Need include exact patterns. Use edit inserting after paragraph. Need be careful not too long but fine.

Table:

```
| Job | Runs when changed files match |
| --- | --- |
| `lint` | `backend/**`, `.github/workflows/**`, `.github/actions/**`, `scripts/github/protect-main.sh` |
| `build` | same |
| `test` | same |
| `verify` | `docker/**`, `.dockerignore`, `scripts/verification/verify.sh`, `backend/package.json`, `backend/package-lock.json`, `backend/prisma/**`, `backend/tsconfig*.json`, `backend/nest-cli.json`, plus CI files above |
| `ci` | always (gate) |
```

Docs-only patterns not in table? Add note: docs-only changes (`README.md`, `docs/**`, `prompts/**`, `.github/*.md`, templates, CODEOWNERS, dependabot.yml) skip application jobs. Good.

Let's add.

**Tool: edit**

**Input:**

```json
{
  "path": "README.md",
  "oldString": "`ci` job is the single status check referenced by branch protection; it fails if\nany applicable check failed and passes when checks were skipped (for example on\na documentation-only change).",
  "newString": "`ci` job is the single status check referenced by branch protection; it fails if\nany applicable check failed and passes when checks were skipped (for example on\na documentation-only change).\n\nChange detection groups files as follows:\n\n| Job | Runs when changed files match |\n| --- | --- |\n| `lint`, `build`, `test` | `backend/**`, `.github/workflows/**`, `.github/actions/**`, `scripts/github/protect-main.sh` |\n| `verify` | `docker/**`, `.dockerignore`, `scripts/verification/verify.sh`, `backend/package.json`, `backend/package-lock.json`, `backend/prisma/**`, `backend/tsconfig*.json`, `backend/nest-cli.json`, plus the CI files above |\n| `ci` | Always; it is the required status check |\n\nDocs-only changes (`README.md`, `docs/**`, `prompts/**`, `.github/*.md`,\n`.github/ISSUE_TEMPLATE/**`, `.github/CODEOWNERS`, `.github/dependabot.yml`)\nskip all application jobs."
}
```

Edited README.md (1 replacement)

---

## Assistant

_Thinking:_

Need verify shell script syntax and maybe run local checks. The code changes include workflow only; but we can run npm format/lint/build/test to ensure repo still fine? Not necessary for workflow, but verification steps requested. We can at least run actionlint alternative? Could install actionlint via `go install` if network? Might be heavy. Could use `npx actionlint`? Not installed. Maybe use `npm exec --yes actionlint`? Not. We can use `docker run rhysd/actionlint` if docker available? Let's check if docker available. Might be okay. But avoid heavy. Could use `curl` to download actionlint binary from GitHub releases. Is network allowed? webfetch worked. shell may have network. But not necessary. Yet validation is important. Let's try a quick `command -v docker` and maybe `docker run --rm rhysd/actionlint:latest -color .github/workflows/ci.yml`? That could pull image. Might be slow but okay. Alternatively use `go` install. Let's check `command -v go`.

**Tool: shell**

**Input:**

```json
{
  "command": "command -v docker || true; command -v go || true; command -v curl || true"
}
```

/run/current-system/sw/bin/docker
/run/current-system/sw/bin/curl

---

## Assistant

_Thinking:_

No go. Docker available. Could run actionlint container:
`docker run --rm -v "$PWD":/repo -w /repo rhysd/actionlint:latest -color .github/workflows/ci.yml`
Need network pull; maybe image cached? Let's try with timeout 120s.

**Tool: shell**

**Input:**

```json
{
  "command": "docker run --rm -v \"$PWD\":/repo -w /repo rhysd/actionlint:latest -color .github/workflows/ci.yml",
  "timeout": 180000
}
```

Unable to find image 'rhysd/actionlint:latest' locally
latest: Pulling from rhysd/actionlint
b6b4b7b0e257: Pulling fs layer
c09af8888d6a: Pulling fs layer
4ccd7d76ca98: Pulling fs layer
589002ba0eae: Pulling fs layer
b6b4b7b0e257: Download complete
c09af8888d6a: Download complete
402b0b0a10fa: Download complete
589002ba0eae: Download complete
4ccd7d76ca98: Download complete
589002ba0eae: Pull complete
c09af8888d6a: Pull complete
4ccd7d76ca98: Pull complete
b6b4b7b0e257: Pull complete
Digest: sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667
Status: Downloaded newer image for rhysd/actionlint:latest

---

## Assistant

_Thinking:_

No output means actionlint passed? Usually actionlint prints nothing on success. Good. Need maybe run actionlint on composite action? actionlint only workflows, not action.yml. Could use `actionlint -shellcheck=`? Fine.

Need verify shell syntax of gate script and verify.sh with bash -n. Also maybe run npm checks? Let's run `bash -n scripts/verification/verify.sh scripts/github/protect-main.sh`. Gate inline not file; can extract via node? Could just trust. Could run `node` to parse and extract run block then `bash -n` via process substitution? Use shell command with node writing to /tmp and bash -n. Need not.

Need maybe run local npm format/lint/build/test to ensure no source changes broke. We didn't change source. But final verification steps can mention. Maybe run quickly? `cd backend && npm run format:check && npm run lint && npm run build && npm test -- --runInBand` — could take maybe 30s. Let's run to be thorough. Also `docker compose -f docker/docker-compose.yml config --quiet`. Use shell.

**Tool: shell**

**Input:**

```json
{
  "command": "bash -n scripts/verification/verify.sh scripts/github/protect-main.sh && echo 'shell syntax ok'"
}
```

shell syntax ok

**Tool: shell**

**Input:**

```json
{
  "command": "docker compose -f docker/docker-compose.yml config --quiet && echo 'compose config ok'"
}
```

compose config ok

**Tool: shell**

**Input:**

```json
{
  "command": "cd backend && npm run format:check && npm run lint && npm run build && npm test -- --runInBand",
  "timeout": 300000
}
```

> paylink@0.0.1 format:check
> prettier --check "{apps,libs,test}/\*_/_.ts"

Checking formatting...
All matched files use Prettier code style!

> paylink@0.0.1 lint
> eslint "{apps,libs,test}/\*_/_.ts" --max-warnings 0

> paylink@0.0.1 build
> nest build core-service && nest build biller-integration-hub && nest build reconciliation-service

> paylink@0.0.1 test
> jest --runInBand

PASS test/unit/health.controller.spec.ts
HealthController
✓ reports liveness without touching dependencies (8 ms)
✓ reports readiness when Postgres and Redis are reachable (2 ms)
✓ returns 503 when a dependency is unavailable (1 ms)

Test Suites: 1 passed, 1 total
Tests: 3 passed, 3 total
Snapshots: 0 total
Time: 3.628 s
Ran all test suites.

---

## Assistant

_Thinking:_

Need maybe simulate paths-filter behavior locally for a few scenarios? Could use `dorny/paths-filter` locally with act? Not available. Could reason. But maybe test filters using picomatch from node_modules? Is picomatch available? `backend/node_modules/picomatch` maybe as dependency. Could write a quick node script to evaluate our filters against sample file sets. Not necessary but useful. Could use `js-yaml` to parse filters string and `picomatch` if present. Let's check.

**Tool: shell**

**Input:**

```json
{
  "command": "ls backend/node_modules | grep -E '^picomatch$' || true"
}
```

picomatch

---

## Assistant

_Thinking:_

Can simulate. Need parse filters from workflow YAML, then test sample changed file sets:

1. docs-only: README.md, docs/requirements.md, prompts/prompt-log.md, .github/CONTRIBUTING.md → backend false, docker false, ci false, docs true.
2. backend source: backend/apps/core-service/src/main.ts → backend true, others false.
3. package.json: backend/package.json → backend true, docker true.
4. docker: docker/Dockerfile → docker true.
5. workflow: .github/workflows/ci.yml → ci true; `.github/actions/setup-backend/action.yml` → ci true.
6. protect script: scripts/github/protect-main.sh → ci true.
7. verify.sh: scripts/verification/verify.sh → docker true.
   Need note picomatch dot true, patterns with leading dot. Let's run node script.

**Tool: shell**

**Input:**

```json
{
  "command": "node - <<'NODE'\nconst yaml = require('./backend/node_modules/js-yaml');\nconst picomatch = require('./backend/node_modules/picomatch');\nconst fs = require('fs');\nconst doc = yaml.load(fs.readFileSync('.github/workflows/ci.yml', 'utf8'));\nconst filters = yaml.load(doc.jobs.changes.steps.find(s => s.id === 'filter').with.filters);\nconst isMatch = picomatch({ dot: true });\nfunction flags(files) {\n  const out = {};\n  for (const [name, patterns] of Object.entries(filters)) {\n    out[name] = files.some(f => patterns.some(p => isMatch(p, f)));\n  }\n  return out;\n}\nconst cases = {\n  'docs only': ['README.md', 'docs/requirements.md', 'prompts/prompt-log.md', '.github/CONTRIBUTING.md', '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/CODEOWNERS', '.github/dependabot.yml'],\n  'backend source': ['backend/apps/core-service/src/main.ts'],\n  'shared package file': ['backend/package.json'],\n  'docker file': ['docker/Dockerfile'],\n  'workflow file': ['.github/workflows/ci.yml'],\n  'composite action': ['.github/actions/setup-backend/action.yml'],\n  'verification script': ['scripts/verification/verify.sh'],\n  'protection script': ['scripts/github/protect-main.sh'],\n  'prisma schema': ['backend/prisma/schema.prisma'],\n  'dockerignore': ['.dockerignore'],\n};\nfor (const [name, files] of Object.entries(cases)) {\n  console.log(name.padEnd(22), JSON.stringify(flags(files)));\n}\nNODE"
}
```

/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/picomatch/lib/picomatch.js:47
throw new TypeError('Expected pattern to be a non-empty string');
^

TypeError: Expected pattern to be a non-empty string
at picomatch (/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/picomatch/lib/picomatch.js:47:11)
at picomatch (/home/duck/hard-disk/Development/Assignments/Paylink/backend/node_modules/picomatch/index.js:13:10)
at [stdin]:6:17
at runScriptInThisContext (node:internal/vm:219:10)
at node:internal/process/execution:451:12
at [stdin]-wrapper:6:24
at runScriptInContext (node:internal/process/execution:449:60)
at evalFunction (node:internal/process/execution:283:30)
at evalTypeScript (node:internal/process/execution:295:3)
at node:internal/main/eval_stdin:51:5

Node.js v24.21.0

Exited with code 1

---

## Assistant

_Thinking:_

Why empty pattern? Perhaps js-yaml parsed `filters` as object with a key `ci` interpreted? Wait our filter block has `ci:` key; YAML 1.1 might parse `ci` as string. But `on` maybe parsed as true. The filters string may parse fine. The error comes from `picomatch({ dot: true })` — calling picomatch with options only as first arg; need `picomatch('**', {dot:true})` to create matcher. Actually `picomatch(options)` interprets options as pattern. Need `picomatch.makeRe` or `picomatch('**', {dot:true})`. Let's fix.

**Tool: shell**

**Input:**

```json
{
  "command": "node - <<'NODE'\nconst yaml = require('./backend/node_modules/js-yaml');\nconst { makeRe } = require('./backend/node_modules/picomatch');\nconst fs = require('fs');\nconst doc = yaml.load(fs.readFileSync('.github/workflows/ci.yml', 'utf8'));\nconst filters = yaml.load(doc.jobs.changes.steps.find(s => s.id === 'filter').with.filters);\nconst compiled = Object.fromEntries(Object.entries(filters).map(([name, patterns]) => [name, patterns.map(p => makeRe(p, { dot: true }))]));\nfunction flags(files) {\n  const out = {};\n  for (const [name, regexes] of Object.entries(compiled)) {\n    out[name] = files.some(f => regexes.some(re => re.test(f)));\n  }\n  return out;\n}\nconst cases = {\n  'docs only': ['README.md', 'docs/requirements.md', 'prompts/prompt-log.md', '.github/CONTRIBUTING.md', '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/CODEOWNERS', '.github/dependabot.yml'],\n  'backend source': ['backend/apps/core-service/src/main.ts'],\n  'shared package file': ['backend/package.json'],\n  'docker file': ['docker/Dockerfile'],\n  'workflow file': ['.github/workflows/ci.yml'],\n  'composite action': ['.github/actions/setup-backend/action.yml'],\n  'verification script': ['scripts/verification/verify.sh'],\n  'protection script': ['scripts/github/protect-main.sh'],\n  'prisma schema': ['backend/prisma/schema.prisma'],\n  'dockerignore': ['.dockerignore'],\n};\nfor (const [name, files] of Object.entries(cases)) {\n  console.log(name.padEnd(22), JSON.stringify(flags(files)));\n}\nNODE"
}
```

docs only {"backend":false,"docker":false,"ci":false,"docs":true}
backend source {"backend":true,"docker":false,"ci":false,"docs":false}
shared package file {"backend":true,"docker":true,"ci":false,"docs":false}
docker file {"backend":false,"docker":true,"ci":false,"docs":false}
workflow file {"backend":false,"docker":false,"ci":true,"docs":false}
composite action {"backend":false,"docker":false,"ci":true,"docs":false}
verification script {"backend":false,"docker":true,"ci":false,"docs":false}
protection script {"backend":false,"docker":false,"ci":true,"docs":false}
prisma schema {"backend":true,"docker":true,"ci":false,"docs":false}
dockerignore {"backend":false,"docker":true,"ci":false,"docs":false}

---

## Assistant

_Thinking:_

Great. Need maybe check git diff final. Also check no leftover `build` required references. Use grep.

**Tool: grep**

**Input:**

```json
{
  "pattern": "required|`build` check|named `build`|contexts",
  "path": ".github",
  "include": "*.md"
}
```

Found 3 matches
/home/duck/hard-disk/Development/Assignments/Paylink/.github/CONTRIBUTING.md:
Line 9: one approval is required before merge.

Line 16: enabled by files in the repository; this document only records the required

Line 20: once on `main` (the `ci` check must exist before it can be required).

**Tool: grep**

**Input:**

```json
{
  "pattern": "contexts|check must have run|status check",
  "path": "scripts"
}
```

Found 2 matches
/home/duck/hard-disk/Development/Assignments/Paylink/scripts/github/protect-main.sh:
Line 19: "contexts": ["ci"]

Line 39: echo 'The "ci" check must have run at least once on main before it can be required.'

**Tool: shell**

**Input:**

```json
{
  "command": "git diff --stat && git status --short"
}
```

.github/CONTRIBUTING.md | 6 +-
.github/PULL_REQUEST_TEMPLATE.md | 2 +-
.github/workflows/ci.yml | 136 ++++++++++++++++++++++++++++++++++-----
README.md | 26 ++++++--
scripts/github/protect-main.sh | 4 +-
5 files changed, 146 insertions(+), 28 deletions(-)
M .github/CONTRIBUTING.md
M .github/PULL_REQUEST_TEMPLATE.md
M .github/workflows/ci.yml
M README.md
M scripts/github/protect-main.sh
?? .github/actions/
?? backend/test/integration/

---

## Assistant

_Thinking:_

Need final answer with outputs 1-5. Need mention untracked backend/test/integration/.gitkeep left untouched (user work). Need maybe mention not committed. User asked "apply" so implemented. Need concise but include all requested outputs.

Need include file paths and verification steps. Need list patterns per job. Need branch protection changes. Need verification steps performed and additional recommended.

Need be accurate about `ci` gate and status check. Need mention `build` job still exists but is no longer required; branch protection must require `ci`. Could mention old `build` check will no longer be reported (or may be skipped) so admins must switch. Need mention protection not applied automatically; run script with OWNER/REPO or GitHub UI.

Need mention change detection strategy: `dorny/paths-filter@v4` in always-run `changes` job; outputs used by job-level `if`; gate job ensures required check stable; no workflow-level path filters so required checks never go pending. On PR uses API with `pull-requests: read`; on push uses `base: ${{ github.ref }}` comparing to previous commit. Need mention composite action avoids duplicate setup.

Need list file patterns associated with each CI job:

- changes: all / no filter patterns? Actually changes job runs always; output filters listed. Could list filters rather than job.
- lint/build/test: backend/**, .github/workflows/**, .github/actions/\*\*, scripts/github/protect-main.sh
- verify: docker/**, .dockerignore, scripts/verification/verify.sh, backend/package.json, backend/package-lock.json, backend/prisma/**, backend/tsconfig\*.json, backend/nest-cli.json, plus CI files
- ci: always
- docs-only: skip app jobs (README.md, docs/**, prompts/**, .github/\*.md, .github/ISSUE_TEMPLATE/\*\*, .github/CODEOWNERS, .github/dependabot.yml)

Need mention shared files trigger necessary checks: package.json/lock trigger both code jobs and verify; config files under backend trigger code; workflow/action changes trigger all.

Need branch protection: switch required context `build` → `ci`; update script/docs done; admin must apply on GitHub; classic API script updated. Need mention first run of `ci` must exist on main before requiring.

Need verification steps:

- `actionlint` passed via docker.
- `bash -n` on scripts.
- `docker compose config --quiet` passed.
- local npm format/lint/build/test passed.
- simulated path filters with representative changed-file sets, results as expected.
- recommended PR verification: open docs-only PR (only ci green, lint/build/test/verify skipped), source PR (all three code jobs green), Docker PR (verify green), workflow PR (all relevant jobs green), intentionally failing check (ci red), both PR and push events. Also confirm required check name in branch protection.

Need maybe mention Docker smoke test will now run in CI on Docker-related PRs, preserving verify.sh behavior. Good.

Need not overdo. But output requirements 1-5. Use headings.

Let's compose final answer with bullets. Ensure clear file paths. Mention no plan file created. No need.

Potential caveat: We changed `actions/setup-node` to v7; "Use maintained versions" satisfied. `dorny/paths-filter@v4` latest v4.0.3. Good.

Potential caveat: `base: ${{ github.ref }}` on push compares previous commit; mention. On PR ignored. Good.

Need maybe mention concurrency unchanged. Fine.

Let's final.

Applied.

## 1. Updated workflow files

- `.github/workflows/ci.yml` — rewritten with `changes`, `lint`, `build`, `test`, `verify`, and a stable `ci` gate job.
- `.github/actions/setup-backend/action.yml` — new composite action holding checkout, Node setup, `npm ci`, and Prisma generation so jobs do not duplicate setup logic.
- `scripts/github/protect-main.sh` — required context changed from `build` to `ci`.
- `.github/CONTRIBUTING.md`, `.github/PULL_REQUEST_TEMPLATE.md`, `README.md` — documentation updated for the new required check and filters.

`scripts/verification/verify.sh` is unchanged; the new `verify` job calls it directly.

## 2. Change-detection strategy

The always-running `changes` job uses `dorny/paths-filter@v4` to produce `backend`, `docker`, `ci`, and `docs` outputs. Dependent jobs use job-level `if:` conditions, so no workflow-level `paths:` filters are used and required checks never stay pending for skipped runs.

- `pull_request`: paths-filter reads changed files via the GitHub API (`pull-requests: read`).
- `push`: `base: ${{ github.ref }}` compares against the previous commit on that branch.
- `ci` always runs and fails if `changes`, `lint`, `build`, `test`, or `verify` failed or was cancelled; skipped jobs are accepted.

Shared setup lives in `.github/actions/setup-backend`, and `actions/setup-node` was bumped from v4 to v7. `actions/checkout@v7` remains.

## 3. File patterns per job

| Job / area              | Patterns                                                                                                                                                                                                             |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `changes`               | Always runs; emits `backend`, `docker`, `ci`, `docs` flags.                                                                                                                                                          |
| `lint`, `build`, `test` | `backend/**`, `.github/workflows/**`, `.github/actions/**`, `scripts/github/protect-main.sh`                                                                                                                         |
| `verify`                | `docker/**`, `.dockerignore`, `scripts/verification/verify.sh`, `backend/package.json`, `backend/package-lock.json`, `backend/prisma/**`, `backend/tsconfig*.json`, `backend/nest-cli.json`, plus the CI files above |
| `ci`                    | Always; single required gate.                                                                                                                                                                                        |
| Docs-only (no app jobs) | `README.md`, `docs/**`, `prompts/**`, `.github/*.md`, `.github/ISSUE_TEMPLATE/**`, `.github/CODEOWNERS`, `.github/dependabot.yml`                                                                                    |

Examples: a `backend/apps/**` change triggers lint, build, and test; `backend/package.json` triggers those plus Docker verification; `docker/Dockerfile` triggers `verify`; a docs-only change triggers only the `ci` gate.

## 4. Branch protection changes

Required status check must be switched from `build` to `ci`. The script and docs are updated, but GitHub itself still needs an admin action:

```bash
OWNER=your-user-or-org REPO=paylink ./scripts/github/protect-main.sh
```

Or update Settings → Branches → `main` → required status checks manually. The `ci` check must have run once on `main` before it can be selected. Note that `build` still exists as a job name, but it is no longer the required gate and may be skipped on non-backend changes.

## 5. Verification steps

Already run locally:

- `actionlint` on `.github/workflows/ci.yml` — passed.
- `bash -n scripts/verification/verify.sh scripts/github/protect-main.sh` — passed.
- `docker compose -f docker/docker-compose.yml config --quiet` — passed.
- `npm run format:check && npm run lint && npm run build && npm test -- --runInBand` from `backend/` — passed.
- Simulated paths-filter matching for docs, source, package, Docker, workflow, action, Prisma, and verify-script changes — all flags matched as intended.

Recommended GitHub checks before merging:

1. Open a docs-only PR: `ci` green; `lint`, `build`, `test`, `verify` skipped.
2. Open a backend-source PR: `lint`, `build`, `test`, `ci` green.
3. Open a Docker/shared-file PR: `verify` green, including compose smoke test.
4. Open a workflow-only PR: all relevant jobs green.
5. Push directly to a branch: same filtered behavior as PRs.
6. Temporarily force one applicable job to fail: `ci` must go red.
7. Confirm branch protection requires `ci`, not `build`.

The pre-existing untracked `backend/test/integration/.gitkeep` was left untouched.
