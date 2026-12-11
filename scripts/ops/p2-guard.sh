#!/usr/bin/env bash
# P2 ownership move: one run lock, a pre-edit copy of every touched file and a
# hash-verified restore. Never touches files outside the manifest, so unrelated
# dirty work survives.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STATE="${P2_STATE_DIR:-/tmp/opencode/p2}"
BUFFER="$STATE/buffer-b"
MANIFEST="$STATE/manifest.sha256"
ACTIVE="$STATE/ACTIVE"
LOCK="${P2_LOCK:-/tmp/opencode/p2.lock}"

FILES=(
  AGENTS.md
  ISSUES.md
  docs/api/openapi.yaml
  docs/api/api-endpoints.md
  docs/design/seq-refund-completed-payment.puml
  docs/design/er.puml
  backend/apps/s1-access-security/prisma/schema.prisma
  backend/apps/s1-access-security/prisma/migrations/20261210000000_s1_lease/migration.sql
  backend/apps/s1-access-security/src/app.module.ts
  backend/apps/s1-access-security/src/ownership/lease.service.ts
  backend/apps/s1-access-security/src/ownership/lease.module.ts
  backend/apps/s1-access-security/src/ownership/ownership.guard.ts
  backend/apps/s2-account-ledger/SPEC.md
  backend/apps/s2-account-ledger/src/account-ledger/accounts-wallet.controller.ts
  backend/apps/s2-account-ledger/src/account-ledger/legacy-refunds.controller.ts
  backend/apps/s2-account-ledger/src/account-ledger/account-ledger.module.ts
  backend/apps/s3-payment-orchestration/SPEC.md
  backend/apps/s3-payment-orchestration/prisma/schema.prisma
  backend/apps/s3-payment-orchestration/prisma/migrations/20261210000001_s3_refund_recovery/migration.sql
  backend/apps/s3-payment-orchestration/src/payments/dto/payments.dto.ts
  backend/apps/s3-payment-orchestration/src/payments/payments.module.ts
  backend/apps/s3-payment-orchestration/src/payments/refunds.controller.ts
  backend/apps/s3-payment-orchestration/src/payments/refunds.service.ts
  backend/apps/s3-payment-orchestration/src/payments/ports/refund-resume.port.ts
  backend/apps/s3-payment-orchestration/src/payments/repositories/refund-request.repository.ts
  backend/apps/s3-payment-orchestration/src/payments/workers/refund-recovery.worker.ts
  backend/platform/src/config/validation.schema.ts
  backend/platform/src/index.ts
  backend/platform/src/ownership/refund-owner.ts
  backend/test/integration/lease.spec.ts
  backend/test/unit/refund-owner.spec.ts
  backend/test/unit/refund-recovery.spec.ts
)

usage() {
  cat <<USAGE
Usage: scripts/ops/p2-guard.sh <snapshot|restore|status>

  snapshot  lock the run, copy every touched file to $BUFFER, write $MANIFEST
  restore   copy the buffer back, verify every hash, remove the active marker
  status    show the marker and how many touched files differ from the manifest
USAGE
}

lock_run() {
  mkdir -p "$(dirname "$LOCK")"
  exec 9>"$LOCK"
  if ! flock -w 5 9; then
    echo "another P2 run holds $LOCK" >&2
    exit 75
  fi
  printf 'pid=%s started=%s\n' "$$" "$(date -Is)" >"$LOCK.info"
}

snapshot() {
  lock_run
  if [ -e "$ACTIVE" ]; then
    echo "snapshot already active at $ACTIVE; run restore first" >&2
    exit 1
  fi
  rm -rf "$BUFFER"
  mkdir -p "$STATE" "$BUFFER"
  : >"$MANIFEST"
  for file in "${FILES[@]}"; do
    if [ -e "$ROOT/$file" ]; then
      mkdir -p "$BUFFER/$(dirname "$file")"
      cp -p "$ROOT/$file" "$BUFFER/$file"
      printf '%s  %s\n' "$(sha256sum "$ROOT/$file" | cut -d' ' -f1)" "$file" >>"$MANIFEST"
    else
      printf 'absent  %s\n' "$file" >>"$MANIFEST"
    fi
  done
  date -Is >"$ACTIVE"
  echo "snapshot: ${#FILES[@]} paths recorded in $MANIFEST"
}

restore() {
  lock_run
  if [ ! -e "$MANIFEST" ]; then
    echo "no manifest at $MANIFEST; nothing to restore" >&2
    exit 1
  fi
  local hash file bad=0 actual
  while IFS=' ' read -r hash file; do
    if [ "$hash" = absent ]; then
      rm -f "$ROOT/$file"
      continue
    fi
    mkdir -p "$ROOT/$(dirname "$file")"
    cp -p "$BUFFER/$file" "$ROOT/$file"
  done <"$MANIFEST"

  while IFS=' ' read -r hash file; do
    if [ "$hash" = absent ]; then
      if [ -e "$ROOT/$file" ]; then
        echo "restore mismatch: $file should be absent" >&2
        bad=1
      fi
      continue
    fi
    actual="$(sha256sum "$ROOT/$file" | cut -d' ' -f1)"
    if [ "$actual" != "$hash" ]; then
      echo "restore mismatch: $file" >&2
      bad=1
    fi
  done <"$MANIFEST"

  if [ "$bad" -ne 0 ]; then
    echo "restore failed verification; buffer left at $BUFFER" >&2
    exit 1
  fi
  rm -f "$ACTIVE"
  echo "restore: verified ${#FILES[@]} paths"
}

status() {
  if [ -e "$ACTIVE" ]; then
    echo "active since $(cat "$ACTIVE")"
  else
    echo "inactive"
  fi
  [ -e "$MANIFEST" ] || return 0
  local hash file actual differing=0
  while IFS=' ' read -r hash file; do
    if [ "$hash" = absent ]; then
      [ -e "$ROOT/$file" ] && differing=$((differing + 1))
      continue
    fi
    actual="$(sha256sum "$ROOT/$file" 2>/dev/null | cut -d' ' -f1 || true)"
    [ "$actual" = "$hash" ] || differing=$((differing + 1))
  done <"$MANIFEST"
  echo "touched paths differing from snapshot: $differing"
}

case "${1:-}" in
  snapshot) snapshot ;;
  restore) restore ;;
  status) status ;;
  *) usage; exit 64 ;;
esac
