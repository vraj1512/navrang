#!/usr/bin/env bash
#
# One-shot installer for the Navrang nightly MongoDB backup cron job.
# Run this ONCE on the Oracle VPS host. It is idempotent — running it again
# just refreshes the cron line, it never creates duplicates.
#
# Usage (on the Oracle VPS, as the ubuntu user):
#   bash ~/navrang/backend/scripts/setup_backup_cron.sh
#
# Defaults assume the repo is checked out at /home/ubuntu/navrang (the live
# Oracle VPS layout per CLAUDE.md). Override with REPO_DIR / ENV_FILE /
# LOG_FILE / CRON_SCHEDULE env vars if your layout differs.
#
set -euo pipefail

REPO_DIR="${REPO_DIR:-/home/ubuntu/navrang}"
ENV_FILE="${ENV_FILE:-${REPO_DIR}/.env}"
LOG_FILE="${LOG_FILE:-/var/log/navrang-backup.log}"
BACKUP_SCRIPT="${REPO_DIR}/backend/scripts/backup_mongo.sh"
# 2 AM IST = 20:30 UTC (cron on the VPS runs in UTC)
CRON_SCHEDULE="${CRON_SCHEDULE:-30 20 * * *}"

# Marker comment lets us find & replace our own line without touching others.
MARKER="# navrang-nightly-backup (managed by setup_backup_cron.sh)"

# ---------- Pre-flight ----------
if [[ ! -f "${BACKUP_SCRIPT}" ]]; then
    echo "ERROR: backup script not found at ${BACKUP_SCRIPT}" >&2
    echo "       Set REPO_DIR to where the repo is checked out." >&2
    exit 1
fi
if [[ ! -f "${ENV_FILE}" ]]; then
    echo "ERROR: env file not found at ${ENV_FILE}" >&2
    echo "       Set ENV_FILE to your deployment .env path." >&2
    exit 1
fi
chmod +x "${BACKUP_SCRIPT}"

# ---------- Build the cron line ----------
CRON_LINE="${CRON_SCHEDULE} cd ${REPO_DIR} && set -a && . ${ENV_FILE} && set +a && UPLOAD_TO_R2=1 ${BACKUP_SCRIPT} >> ${LOG_FILE} 2>&1 ${MARKER}"

# ---------- Install idempotently ----------
# Keep every existing crontab line EXCEPT our previous managed one, then append fresh.
EXISTING="$(crontab -l 2>/dev/null | grep -vF "${MARKER}" || true)"
printf '%s\n%s\n' "${EXISTING}" "${CRON_LINE}" | sed '/^$/d' | crontab -

echo "Installed nightly backup cron:"
echo "  ${CRON_LINE}"
echo
echo "Verify with:   crontab -l"
echo "After tonight: ls -lh /var/backups/navrang/\$(date +%Y-%m-%d)/ && tail -n 30 ${LOG_FILE}"
echo
echo "Run one now to confirm it works before relying on it:"
echo "  cd ${REPO_DIR} && set -a && . ${ENV_FILE} && set +a && UPLOAD_TO_R2=1 ${BACKUP_SCRIPT}"
