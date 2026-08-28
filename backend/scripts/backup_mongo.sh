#!/usr/bin/env bash
#
# MongoDB Daily Backup Script for Navrang Jewellers ERP
# ------------------------------------------------------
# Creates a compressed mongodump archive inside the MongoDB container
# and copies it out to the host. Optionally uploads to Cloudflare R2.
#
# This script is NOT scheduled automatically. Admin must enable it via
# host cron (see BACKUP_NOTE.md at repo root).
#
# Usage:
#   ./backend/scripts/backup_mongo.sh             # Local dump only
#   UPLOAD_TO_R2=1 ./backend/scripts/backup_mongo.sh   # Local + R2 upload
#
# Required env vars (loaded from /opt/navrang/.env or current shell):
#   MONGO_ROOT_PASSWORD   - MongoDB admin password
#   DB_NAME               - Database name (default: navratna_production)
#
# Optional env vars (only when UPLOAD_TO_R2=1):
#   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME
#

set -euo pipefail

# ---------- Configuration ----------
CONTAINER="${MONGO_CONTAINER:-nj-mongodb}"
DB_NAME="${DB_NAME:-navratna_production}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/navrang}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE_NAME="navrang-${DB_NAME}-${TIMESTAMP}.gz"
HOST_BACKUP_DIR="${BACKUP_ROOT}/${TIMESTAMP%T*}"
HOST_BACKUP_PATH="${HOST_BACKUP_DIR}/${ARCHIVE_NAME}"

# ---------- Pre-flight ----------
if [[ -z "${MONGO_ROOT_PASSWORD:-}" ]]; then
    echo "[backup] ERROR: MONGO_ROOT_PASSWORD must be set" >&2
    exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
    echo "[backup] ERROR: docker not found in PATH" >&2
    exit 1
fi

if ! docker ps --format '{{.Names}}' | grep -q "^${CONTAINER}$"; then
    echo "[backup] ERROR: container '${CONTAINER}' is not running" >&2
    exit 1
fi

mkdir -p "${HOST_BACKUP_DIR}"

# ---------- Run mongodump inside the container ----------
echo "[backup] Starting mongodump for db=${DB_NAME} -> ${ARCHIVE_NAME}"

# Use the container-internal /backup volume (already mounted in docker-compose.yml)
docker exec "${CONTAINER}" mongodump \
    --username navratna_admin \
    --password "${MONGO_ROOT_PASSWORD}" \
    --authenticationDatabase admin \
    --db "${DB_NAME}" \
    --archive="/backup/${ARCHIVE_NAME}" \
    --oplog \
    --gzip

# Copy archive out to host
docker cp "${CONTAINER}:/backup/${ARCHIVE_NAME}" "${HOST_BACKUP_PATH}"

# Clean up the in-container copy (keeps the volume small)
docker exec "${CONTAINER}" rm -f "/backup/${ARCHIVE_NAME}"

echo "[backup] Wrote ${HOST_BACKUP_PATH} ($(du -h "${HOST_BACKUP_PATH}" | cut -f1))"

# ---------- Optional: upload to Cloudflare R2 ----------
if [[ "${UPLOAD_TO_R2:-0}" == "1" ]]; then
    if [[ -z "${R2_ACCOUNT_ID:-}" || -z "${R2_ACCESS_KEY_ID:-}" \
       || -z "${R2_SECRET_ACCESS_KEY:-}" || -z "${R2_BUCKET_NAME:-}" ]]; then
        echo "[backup] ERROR: UPLOAD_TO_R2=1 but R2_* env vars are not all set" >&2
        exit 1
    fi
    if ! command -v aws >/dev/null 2>&1; then
        echo "[backup] ERROR: aws CLI not installed (required for R2 upload)" >&2
        exit 1
    fi

    R2_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
    R2_KEY="backups/${TIMESTAMP%T*}/${ARCHIVE_NAME}"

    echo "[backup] Uploading to R2: s3://${R2_BUCKET_NAME}/${R2_KEY}"
    AWS_ACCESS_KEY_ID="${R2_ACCESS_KEY_ID}" \
    AWS_SECRET_ACCESS_KEY="${R2_SECRET_ACCESS_KEY}" \
        aws s3 cp "${HOST_BACKUP_PATH}" \
            "s3://${R2_BUCKET_NAME}/${R2_KEY}" \
            --endpoint-url "${R2_ENDPOINT}"
    echo "[backup] R2 upload complete"
fi

# ---------- Retention: delete host-side backups older than RETENTION_DAYS ----------
find "${BACKUP_ROOT}" -type f -name 'navrang-*.gz' -mtime "+${RETENTION_DAYS}" -print -delete || true
find "${BACKUP_ROOT}" -type d -empty -mindepth 1 -delete || true

echo "[backup] Done."
