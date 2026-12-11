#!/usr/bin/env bash
# Bring the local stack up fast and safely.
#
#   ./scripts/docker/up.sh          # runtime images, changed services only
#   DEV=1 ./scripts/docker/up.sh    # hot-reload development target (slower)
#
# Fails in under a second when a host port is busy instead of letting Compose
# cancel every service after minutes of waiting.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR/docker"

SERVICES=(
  s1-access-security
  s2-account-ledger
  s3-payment-orchestration
  s4-fraud-risk
  s5-biller-integration
  s6-notification
  s7-reconciliation
)

if [ "${DEV:-0}" = 1 ]; then
  export PAYLINK_TAG="${PAYLINK_TAG:-dev}"
  COMPOSE_FILES=(-f docker-compose.yml -f docker-compose.override.yml)
else
  export PAYLINK_TAG="${PAYLINK_TAG:-local}"
  COMPOSE_FILES=(-f docker-compose.yml)
fi

compose() {
  docker compose "${COMPOSE_FILES[@]}" "$@"
}

# Compose reads docker/.env itself. Load it here only for the port preflight.
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

if command -v ss >/dev/null 2>&1; then
  PORTS=(
    "POSTGRES_PORT:${POSTGRES_PORT:-5432}"
    "REDIS_PORT:${REDIS_PORT:-6379}"
    "KAFKA_PORT:${KAFKA_PORT:-9092}"
    "S1_PORT:${S1_PORT:-3000}"
  )
  fail=0
  for entry in "${PORTS[@]}"; do
    name="${entry%%:*}"
    port="${entry##*:}"
    if ss -ltn "sport = :$port" 2>/dev/null | grep -q LISTEN; then
      echo "port $port for $name is already in use:" >&2
      ss -ltnp "sport = :$port" 2>/dev/null | tail -n +2 >&2 || true
      docker ps --filter "publish=$port" --format '  container {{.Names}} ({{.Image}})' >&2 || true
      fail=1
    fi
  done
  if [ "$fail" = 1 ]; then
    echo "Stop the owner or change the port in docker/.env, then retry." >&2
    exit 1
  fi
  if [ "${CHECK_ONLY:-0}" = 1 ]; then
    echo 'Port preflight passed.'
    exit 0
  fi
else
  echo 'ss not found; skipping port preflight.' >&2
fi

if [ "${DEV:-0}" = 1 ]; then
  # Hot reload: Compose builds the development target and the migration jobs.
  compose up -d --build --remove-orphans
else
  # A missing image, or a development image left under this tag, forces a full
  # rebuild. Otherwise only services touched in the worktree are rebuilt.
  rebuild=0
  for service in "${SERVICES[@]}"; do
    for image in "$service" "$service-migrate"; do
      if ! docker image inspect "paylink/$image:$PAYLINK_TAG" >/dev/null 2>&1; then
        rebuild=1
      fi
    done
    cmd="$(docker image inspect --format '{{json .Config.Cmd}}' "paylink/$service:$PAYLINK_TAG" 2>/dev/null || true)"
    case "$cmd" in
      *tsc*|*tsx*) rebuild=1 ;;
    esac
  done
  if [ "$rebuild" = 1 ]; then
    "$ROOT_DIR/scripts/docker/build.sh"
  else
    CHANGED=1 "$ROOT_DIR/scripts/docker/build.sh"
  fi
  # Infra first so one failure cannot cancel the whole stack.
  compose up -d --wait --remove-orphans postgres redis kafka
  compose up -d --no-build --remove-orphans
fi

echo "Stack up. Health: http://localhost:${S1_PORT:-3000}/api/v1/health/ready"
