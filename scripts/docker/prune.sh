#!/usr/bin/env bash
# Reclaim local Docker disk without touching the running stack's images.
set -euo pipefail

docker builder prune -f "$@"
docker image prune -f
docker container prune -f

docker system df
