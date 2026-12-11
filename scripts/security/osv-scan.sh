#!/usr/bin/env bash
# Scan every service lockfile for known vulnerabilities.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OSV_VERSION="${OSV_VERSION:-v2.7.0}"

docker run --rm \
  -v "$ROOT_DIR:/src" \
  -w /src \
  --entrypoint sh \
  "ghcr.io/google/osv-scanner:${OSV_VERSION}" \
  -c '
    status=0
    for lockfile in backend/package-lock.json backend/platform/package-lock.json backend/apps/*/package-lock.json; do
      /osv-scanner scan -L "$lockfile" --config /src/.osv-scanner.toml || status=1
    done
    exit "$status"
  '
