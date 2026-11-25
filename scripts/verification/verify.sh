#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
COMPOSE_FILE="$ROOT_DIR/docker/docker-compose.yml"
# Host runs fetch localhost directly. Inside the shell, health checks are
# executed inside core-service, which works on any Docker host (including
# rootless, where host.docker.internal cannot reach published ports).
HEALTH_URL="${VERIFY_HEALTH_URL:-http://localhost:3000}"

health_request() {
  local path="$1"
  local show_body="$2"
  local script
  if [ "$show_body" = true ]; then
    script="fetch('$HEALTH_URL$path').then(r => r.text()).then(t => console.log('GET $path ->', t))"
  else
    script="fetch('$HEALTH_URL$path').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
  fi

  if [ "${VERIFY_HEALTH_MODE:-url}" = exec ]; then
    docker compose -f "$COMPOSE_FILE" exec -T core-service node -e "$script"
  else
    node -e "$script"
  fi
}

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
    if health_request /health/ready false 2>/dev/null; then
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

  health_request /health true
else
  printf '\nDocker daemon unavailable; skipped compose smoke test.\n'
fi

printf '\nAll verification checks passed.\n'
