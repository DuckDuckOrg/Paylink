#!/usr/bin/env bash
# Build independent runtime and migration images through one parallel Bake graph.
#
#   ./scripts/docker/build.sh                 # all 14 images
#   SERVICE=s3-payment-orchestration ./scripts/docker/build.sh   # one service
#   CHANGED=1 ./scripts/docker/build.sh       # only services touched in the worktree
#   PUSH=1 PAYLINK_TAG=1.0 ./scripts/docker/build.sh
#   CACHE_DIR=/path/to/cache ./scripts/docker/build.sh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export PAYLINK_TAG="${PAYLINK_TAG:-local}"

SERVICES=(
  s1-access-security
  s2-account-ledger
  s3-payment-orchestration
  s4-fraud-risk
  s5-biller-integration
  s6-notification
  s7-reconciliation
)

# A shared change invalidates every service image.
shared_change() {
  git -C "$ROOT_DIR" status --porcelain=v1 |
    awk '{print $2}' |
    grep -Eq '^backend/(platform/|package(-lock)?\.json$|tsconfig|\.npmrc|test/|jest|eslint)'
}

changed_services() {
  local files
  files="$(git -C "$ROOT_DIR" status --porcelain=v1 | awk '{print $2}')"
  if shared_change; then
    printf '%s\n' "${SERVICES[@]}"
    return
  fi
  local service
  for service in "${SERVICES[@]}"; do
    printf '%s\n' "$files" | grep -q "^backend/apps/$service/" && printf '%s\n' "$service"
  done
}

selected=()
if [ -n "${SERVICE:-}" ]; then
  selected=("$SERVICE")
elif [ "${CHANGED:-0}" = 1 ]; then
  while IFS= read -r service; do
    [ -n "$service" ] && selected+=("$service")
  done < <(changed_services)
  if [ "${#selected[@]}" -eq 0 ]; then
    echo 'No service changes detected; nothing to build.'
    exit 0
  fi
fi

targets=()
for service in "${selected[@]}"; do
  targets+=("$service" "$service-migrate")
done

args=()
if [ "${PUSH:-0}" = 1 ]; then
  args+=(--push)
fi
if [ "${GHA_CACHE:-0}" = 1 ]; then
  args+=(
    --set "*.cache-from=type=gha"
    --set "*.cache-to=type=gha,mode=max"
  )
fi
# Optional persistent cache across machines/CI runs. Local BuildKit cache is
# used automatically when this is unset.
if [ -n "${CACHE_DIR:-}" ]; then
  args+=(
    --set "*.cache-from=type=local,src=${CACHE_DIR}"
    --set "*.cache-to=type=local,dest=${CACHE_DIR},mode=max"
  )
fi

cd "$ROOT_DIR/docker"
if [ "${DRY_RUN:-0}" = 1 ]; then
  printf 'bake targets: %s\n' "${targets[*]:-<default group>}"
  exit 0
fi
docker buildx bake --allow=fs.read=../backend -f bake.hcl "${targets[@]}" "${args[@]}"
