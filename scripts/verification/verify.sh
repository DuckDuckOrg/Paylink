#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
COMPOSE_FILE="$ROOT_DIR/docker/docker-compose.yml"

printf '\n== format check ==\n'
(cd "$BACKEND_DIR" && npm run format:check)

printf '\n== lint ==\n'
(cd "$BACKEND_DIR" && npm run lint)

printf '\n== build ==\n'
(cd "$BACKEND_DIR" && npm run build)

printf '\n== unit tests ==\n'
(cd "$BACKEND_DIR" && npm test -- --runInBand)

printf '\n== diagram syntax ==\n'
if command -v plantuml >/dev/null 2>&1; then
  mapfile -d '' diagrams < <(find "$ROOT_DIR/docs" -type f -name '*.puml' -print0 | sort -z)
  if [ "${#diagrams[@]}" -gt 0 ]; then
    plantuml -checkonly "${diagrams[@]}"
  else
    printf 'No .puml files found; skipped diagram syntax check.\n'
  fi
else
  printf 'plantuml unavailable; skipped diagram syntax check.\n'
fi

printf '\n== compose config ==\n'
docker compose -f "$COMPOSE_FILE" config --quiet

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  printf '\n== docker smoke test ==\n'
  docker compose -f "$COMPOSE_FILE" up --build -d
  trap 'docker compose -f "$COMPOSE_FILE" down -v' EXIT

  ready=false
  for _ in $(seq 1 45); do
    if node -e "fetch('http://localhost:3000/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
      ready=true
      break
    fi
    sleep 2
  done

  if [ "$ready" != true ]; then
    echo 'GET /health/ready did not become healthy in time' >&2
    docker compose -f "$COMPOSE_FILE" logs --tail=100 >&2
    exit 1
  fi

  node -e "fetch('http://localhost:3000/health').then(r => r.text()).then(t => console.log('GET /health ->', t))"
else
  printf '\nDocker daemon unavailable; skipped compose smoke test.\n'
fi

printf '\nAll verification checks passed.\n'
