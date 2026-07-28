#!/usr/bin/env bash
#
# One-shot installer for the Navrang Docker cleanup cron job.
# Run this ONCE on the Oracle VPS host. It is idempotent — running it again
# just refreshes the cron line, it never creates duplicates.
#
# Usage (on the Oracle VPS, as the ubuntu user — installs into ROOT crontab via sudo):
#   bash ~/navrang/backend/scripts/setup_docker_cleanup_cron.sh
#
# Requires passwordless sudo (docker system prune needs root/docker-group access).
#
# Defaults assume the repo is checked out at /home/ubuntu/navrang (the live
# Oracle VPS layout per CLAUDE.md). Override with REPO_DIR / LOG_FILE /
# CRON_SCHEDULE / PRUNE_AGE env vars if your layout differs.
#
set -euo pipefail

REPO_DIR="${REPO_DIR:-/home/ubuntu/navrang}"
LOG_FILE="${LOG_FILE:-/var/log/navrang-docker-cleanup.log}"
CLEANUP_SCRIPT="${REPO_DIR}/backend/scripts/docker_cleanup.sh"
# Every 3 days at 3:15 AM UTC (server time). Runs on day-of-month 1,4,7,...31.
CRON_SCHEDULE="${CRON_SCHEDULE:-15 3 */3 * *}"
PRUNE_AGE="${PRUNE_AGE:-72h}"

# Marker comment lets us find & replace our own line without touching others.
MARKER="# navrang-docker-cleanup (managed by setup_docker_cleanup_cron.sh)"

# ---------- Pre-flight ----------
if [[ ! -f "${CLEANUP_SCRIPT}" ]]; then
    echo "ERROR: cleanup script not found at ${CLEANUP_SCRIPT}" >&2
    echo "       Set REPO_DIR to where the repo is checked out." >&2
    exit 1
fi
chmod +x "${CLEANUP_SCRIPT}"

# ---------- Build the cron line ----------
CRON_LINE="${CRON_SCHEDULE} PRUNE_AGE=${PRUNE_AGE} ${CLEANUP_SCRIPT} >> ${LOG_FILE} 2>&1 ${MARKER}"

# ---------- Install into ROOT's crontab idempotently ----------
# docker system prune needs root/docker-group access, so the job lives in
# root's crontab. We strip any prior line for this script so there is
# never a duplicate job.
EXISTING="$(sudo crontab -l 2>/dev/null | grep -vF "${CLEANUP_SCRIPT}" | grep -vF "${MARKER}" || true)"
printf '%s\n%s\n' "${EXISTING}" "${CRON_LINE}" | sed '/^$/d' | sudo crontab -

echo "Installed Docker cleanup cron in ROOT crontab (runs every 3 days):"
echo "  ${CRON_LINE}"
echo
echo "Verify with:   sudo crontab -l"
echo "After it runs: sudo tail -n 30 ${LOG_FILE}"
echo
echo "Run one now (as root) to confirm it works before relying on it:"
echo "  sudo PRUNE_AGE=${PRUNE_AGE} bash ${CLEANUP_SCRIPT}"
