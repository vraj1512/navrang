#!/usr/bin/env bash
#
# Docker Cleanup Script for Navrang Jewellers ERP
# ------------------------------------------------
# Removes dangling images, stopped containers, unused networks, and build
# cache older than a threshold. Never touches volumes (DB data is safe).
#
# This script is NOT scheduled automatically. Admin must enable it via
# host cron (see setup_docker_cleanup_cron.sh).
#
# Usage:
#   ./backend/scripts/docker_cleanup.sh
#

set -euo pipefail

# Only reclaim things older than this to avoid nuking images/layers a
# deploy just pulled seconds ago.
PRUNE_AGE="${PRUNE_AGE:-72h}"

if ! command -v docker >/dev/null 2>&1; then
    echo "[docker-cleanup] ERROR: docker not found in PATH" >&2
    exit 1
fi

echo "[docker-cleanup] Disk usage before:"
docker system df

echo "[docker-cleanup] Pruning stopped containers, dangling images, unused networks, and build cache older than ${PRUNE_AGE} (volumes untouched)..."
docker system prune -af --filter "until=${PRUNE_AGE}"

echo "[docker-cleanup] Disk usage after:"
docker system df

echo "[docker-cleanup] Done."
