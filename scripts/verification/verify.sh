#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
COMPOSE_FILE="$ROOT_DIR/docker/docker-compose.yml"
PROJECT="${VERIFY_PROJECT:-paylink-verify}"
S1_PORT="${S1_PORT:-3100}"
export S1_PORT
export POSTGRES_PORT="${POSTGRES_PORT:-55432}"
export REDIS_PORT="${REDIS_PORT:-56379}"
export KAFKA_PORT="${KAFKA_PORT:-59092}"
export PORTAINER_HTTP_PORT="${PORTAINER_HTTP_PORT:-9100}"
export PORTAINER_HTTPS_PORT="${PORTAINER_HTTPS_PORT:-9444}"
export PAYLINK_TAG="${PAYLINK_TAG:-verify}"
# Generated per run; secrets never live in tracked files.
export BETTER_AUTH_SECRET="${BETTER_AUTH_SECRET:-$(node -p "require('node:crypto').randomBytes(32).toString('hex')")}"
export INTERNAL_SERVICE_TOKEN="${INTERNAL_SERVICE_TOKEN:-$(node -p "require('node:crypto').randomBytes(24).toString('hex')")}"
export S2_REGISTRATION_HMAC_KID="${S2_REGISTRATION_HMAC_KID:-k1}"
export S2_REGISTRATION_HMAC_SECRET="${S2_REGISTRATION_HMAC_SECRET:-$(node -p "require('node:crypto').randomBytes(32).toString('hex')")}"
export S2_REGISTRATION_KEY_ENCRYPTION_SECRET="${S2_REGISTRATION_KEY_ENCRYPTION_SECRET:-$(node -p "require('node:crypto').randomBytes(32).toString('hex')")}"
HEALTH_URL="http://127.0.0.1:${S1_PORT}"

compose() {
  docker compose -p "$PROJECT" -f "$COMPOSE_FILE" "$@"
}

APP_SERVICES=(
  s1-access-security
  s2-account-ledger
  s3-payment-orchestration
  s4-fraud-risk
  s5-biller-integration
  s6-notification
  s7-reconciliation
)
MIGRATE_SERVICES=(
  migrate-s1-access-security
  migrate-s2-account-ledger
  migrate-s3-payment-orchestration
  migrate-s4-fraud-risk
  migrate-s5-biller-integration
  migrate-s6-notification
  migrate-s7-reconciliation
)

wait_for_health() {
  local target="$1"
  local script="$2"
  for _ in $(seq 1 60); do
    if [ "$target" = host ]; then
      node -e "$script" 2>/dev/null && return 0
    else
      compose exec -T "$target" node -e "$script" 2>/dev/null && return 0
    fi
    sleep 2
  done
  return 1
}

cleanup() {
  docker rm -f paylink-verify-standalone >/dev/null 2>&1 || true
  compose down -v >/dev/null 2>&1 || true
  # The verify tag is scratch space; keep the dev `local` images.
  if [ "$PAYLINK_TAG" != local ]; then
    for service in "${APP_SERVICES[@]}"; do
      docker image rm "paylink/$service:$PAYLINK_TAG" \
        "paylink/$service-migrate:$PAYLINK_TAG" >/dev/null 2>&1 || true
    done
  fi
}

printf '\n== versions ==\n'
node "$ROOT_DIR/scripts/check-versions.mjs"

printf '\n== format check ==\n'
(cd "$BACKEND_DIR" && npm run format:check)

printf '\n== lint ==\n'
(cd "$BACKEND_DIR" && npm run lint)

printf '\n== build ==\n'
(cd "$BACKEND_DIR" && npm run build)

printf '\n== unit tests ==\n'
(cd "$BACKEND_DIR" && npm test -- --maxWorkers=2)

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

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  printf '\nDocker daemon unavailable; skipped compose smoke test.\n'
  printf '\nAll verification checks passed.\n'
  exit 0
fi

if [ "${VERIFY_STACK:-1}" = 0 ]; then
  printf '\n== compose config ==\n'
  compose config --quiet
  printf '\nVERIFY_STACK=0; skipped stack smoke test.\n'
  printf '\nAll verification checks passed.\n'
  exit 0
fi

printf '\n== compose config ==\n'
compose config --quiet

printf '\n== compose smoke test ==\n'
trap cleanup EXIT
# Bake builds runtime and migrate targets in parallel with shared cache.
"$ROOT_DIR/scripts/docker/build.sh"
compose up -d --no-build

for service in "${MIGRATE_SERVICES[@]}"; do
  finished=false
  for _ in $(seq 1 120); do
    container="$(compose ps -a -q "$service" 2>/dev/null || true)"
    [ -n "$container" ] || { sleep 2; continue; }
    if [ "$(docker inspect -f '{{.State.Status}}' "$container")" = exited ]; then
      if [ "$(docker inspect -f '{{.State.ExitCode}}' "$container")" != 0 ]; then
        echo "$service failed" >&2
        compose logs "$service" >&2
        exit 1
      fi
      finished=true
      break
    fi
    sleep 2
  done
  if [ "$finished" != true ]; then
    echo "$service did not finish in time" >&2
    compose logs "$service" >&2
    exit 1
  fi
done

if ! wait_for_health host \
  "fetch('$HEALTH_URL/api/v1/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
  echo "GET $HEALTH_URL/api/v1/health/ready did not become healthy" >&2
  compose logs --tail=100 >&2
  exit 1
fi

for service in "${APP_SERVICES[@]}"; do
  if ! wait_for_health "$service" \
    "fetch('http://localhost:3000/api/v1/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
    echo "$service /api/v1/health/ready did not become healthy" >&2
    compose logs --tail=100 "$service" >&2
    exit 1
  fi
done

printf '\n== kafka topics ==\n'
compose exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list

status="$(node -e "fetch('$HEALTH_URL/api/v1/auth/me').then(async r=>{console.log(r.status, r.headers.get('content-type'));process.exit(r.status===401 && (r.headers.get('content-type')||'').includes('application/problem+json')?0:1)}).catch(()=>process.exit(1))")"
printf 'GET /api/v1/auth/me unauthenticated -> %s\n' "$status"

printf '\n== standalone image smoke test ==\n'
docker run --rm -d --name paylink-verify-standalone \
  --network "${PROJECT}_paylink-net" \
  -e NODE_ENV=production \
  -e PORT=3000 \
  -e SERVICE_NAME=s7-standalone \
  -e DATABASE_URL="postgresql://paylink:paylink@postgres:5432/paylink" \
  -e REDIS_URL=redis://redis:6379 \
  -e KAFKA_BROKERS=kafka:9092 \
  -e BETTER_AUTH_URL=http://localhost:3000 \
  -e "BETTER_AUTH_SECRET=${BETTER_AUTH_SECRET}" \
  "paylink/s7-reconciliation:${PAYLINK_TAG}" >/dev/null

standalone_ready=false
for _ in $(seq 1 30); do
  if docker exec paylink-verify-standalone node -e \
    "fetch('http://localhost:3000/api/v1/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" 2>/dev/null; then
    standalone_ready=true
    break
  fi
  sleep 2
done

if [ "$standalone_ready" != true ]; then
  echo 'standalone image did not become healthy' >&2
  docker logs paylink-verify-standalone >&2
  exit 1
fi

docker rm -f paylink-verify-standalone >/dev/null

printf '\nAll verification checks passed.\n'
