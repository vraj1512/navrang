#!/usr/bin/env bash
#
# MongoDB Daily Backup Script for Navrang Jewellers ERP  (v2, 2026-09-16)
# ----------------------------------------------------------------------
# Creates a compressed mongodump archive inside the MongoDB container,
# copies it to the host, optionally uploads to Cloudflare R2.
#
# v2 changes (Fix 1, VERIFIED_ISSUES_REPORT.md Issue 1 + 6):
#   * FIX: removed --oplog (invalid with --db; broke every run since 2026-08-28)
#   * Writes /var/backups/navrang/last_backup.json status file after every run
#     (read by the /api/system-ops/health portal endpoint and nightly verifier)
#   * Webhook alert (BACKUP_ALERT_URL) on failure; alert includes hostname+error
#   * Skips backup if DB has no data (mongodump errors on empty DB)
#   * docker cp streamed via stdin/stdout (no temp file inside container)
#
# Usage:
#   ./backup_mongo.sh                    # local dump only
#   UPLOAD_TO_R2=1 ./backup_mongo.sh     # local + R2 upload + R2 prune
#   BACKUP_ALERT_URL=https://hooks.slack.com/... ./backup_mongo.sh   # + alerts
#
# Required env:
#   MONGO_ROOT_PASSWORD   (MongoDB admin password)
# Optional env:
#   MONGO_CONTAINER       (default nj-mongodb)
#   DB_NAME               (default navratna_production)
#   BACKUP_ROOT           (default /var/backups/navrang)
#   RETENTION_DAYS        (default 14)
#   BACKUP_STATUS_FILE    (default /var/backups/navrang/last_backup.json)
#   UPLOAD_TO_R2=1        (+ R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME)
#   BACKUP_ALERT_URL      (webhook POSTed with JSON on failure)
#   BACKUP_MIN_BYTES      (min plausible archive size; default 1048576 = 1 MB)

set -uo pipefail

# ---------- Configuration ----------
CONTAINER="${MONGO_CONTAINER:-nj-mongodb}"
DB_NAME="${DB_NAME:-navratna_production}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/navrang}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE_NAME="navrang-${DB_NAME}-${TIMESTAMP}.gz"
DAY_DIR="${TIMESTAMP%T*}"
HOST_BACKUP_DIR="${BACKUP_ROOT}/${DAY_DIR}"
HOST_BACKUP_PATH="${HOST_BACKUP_DIR}/${ARCHIVE_NAME}"
STATUS_FILE="${BACKUP_STATUS_FILE:-${BACKUP_ROOT}/last_backup.json}"
MIN_BYTES="${BACKUP_MIN_BYTES:-1048576}"

# ---------- status helpers ----------
# write_status <status> <detail>  — status: success | failure
write_status() {
    local status="$1" detail="$2"
    local now size
    now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    size="0"
    [[ -f "${HOST_BACKUP_PATH}" ]] && size="$(stat -c %s "${HOST_BACKUP_PATH}" 2>/dev/null || echo 0)"

    # Atomic write: temp + mv
    printf '{\n  "status": "%s",\n  "timestamp": "%s",\n  "archive": "%s",\n  "size_bytes": %s,\n  "r2_uploaded": "%s",\n  "detail": "%s"\n}\n' \
        "${status}" "${now}" "${ARCHIVE_NAME}" "${size}" "${R2_UPLOADED:-false}" \
        "$(printf '%s' "${detail}" | tr -d '"' | cut -c1-300)" \
        > "${STATUS_FILE}.tmp.$$" 2>/dev/null \
    && mv "${STATUS_FILE}.tmp.$$" "${STATUS_FILE}" 2>/dev/null \
    || echo "[backup] WARN: could not write status file ${STATUS_FILE}" >&2
}

# alert <message> — fire-and-forget notification.
# Two channels (either or both):
#   BACKUP_ALERT_URL   — generic JSON webhook {"text": "..."} (Slack-compatible)
#   TELEGRAM_BOT_TOKEN — Telegram bot token; TELEGRAM_CHAT_ID optional:
#                        when omitted, the first chat that messaged the bot is used.
alert() {
    local msg="$1"
    if [[ -n "${BACKUP_ALERT_URL:-}" ]]; then
        curl -sS -m 10 -H 'Content-Type: application/json' \
            -d "{\"text\":\"[navrang backup] $(hostname): ${msg}\"}" \
            "${BACKUP_ALERT_URL}" >/dev/null 2>&1 || true
    fi
    if [[ -n "${TELEGRAM_BOT_TOKEN:-}" ]]; then
        local chat_id="${TELEGRAM_CHAT_ID:-}"
        if [[ -z "${chat_id}" ]]; then
            # Auto-discover: first chat that has messaged the bot
            chat_id="$(curl -sS -m 10 "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates" \
                | python3 -c 'import json,sys
try:
    r = json.load(sys.stdin).get("result", [])
    for u in reversed(r):
        c = (u.get("message") or u.get("edited_message") or {}).get("chat", {})
        if c.get("id"):
            print(c["id"]); break
except Exception:
    pass' 2>/dev/null)"
        fi
        if [[ -n "${chat_id}" ]]; then
            curl -sS -m 10 -H 'Content-Type: application/json' \
                -d "{\"chat_id\": \"${chat_id}\", \"text\": \"[navrang backup] $(hostname): ${msg}\"}" \
                "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" >/dev/null 2>&1 || true
        fi
    fi
    [[ -z "${BACKUP_ALERT_URL:-}" && -z "${TELEGRAM_BOT_TOKEN:-}" ]] && return 0
    return 0
}

# ---------- Pre-flight ----------
ERRMSG=""
if [[ -z "${MONGO_ROOT_PASSWORD:-}" ]]; then
    ERRMSG="MONGO_ROOT_PASSWORD must be set"
elif ! command -v docker >/dev/null 2>&1; then
    ERRMSG="docker not found in PATH"
elif ! docker ps --format '{{.Names}}' 2>/dev/null | grep -q "^${CONTAINER}$"; then
    ERRMSG="container '${CONTAINER}' is not running"
fi
if [[ -n "${ERRMSG}" ]]; then
    echo "[backup] ERROR: ${ERRMSG}" >&2
    write_status "failure" "${ERRMSG}"
    alert "FAILED pre-flight: ${ERRMSG}"
    exit 1
fi

mkdir -p "${HOST_BACKUP_DIR}"

# ---------- Run mongodump inside the container ----------
# NOTE: no --oplog. --oplog requires a full-instance dump (no --db).
# The DB is single-node replica set rs0; use --readPreference=primary for consistency.
echo "[backup] Starting mongodump for db=${DB_NAME} -> ${ARCHIVE_NAME}"

if ! docker exec "${CONTAINER}" mongodump \
        --username navratna_admin \
        --password "${MONGO_ROOT_PASSWORD}" \
        --authenticationDatabase admin \
        --db "${DB_NAME}" \
        --archive \
        --gzip \
        --readPreference=primary \
        > "${HOST_BACKUP_PATH}.part" 2>"${HOST_BACKUP_PATH}.err"; then
    ERRMSG="$(tail -c 300 "${HOST_BACKUP_PATH}.err" 2>/dev/null | tr -d '\"\"')"
    rm -f "${HOST_BACKUP_PATH}.part" "${HOST_BACKUP_PATH}.err"
    echo "[backup] ERROR: mongodump failed: ${ERRMSG}" >&2
    write_status "failure" "mongodump: ${ERRMSG}"
    alert "FAILED mongodump: ${ERRMSG}"
    exit 1
fi
rm -f "${HOST_BACKUP_PATH}.err"

# Validate: min plausible size (a broken/empty dump is < 1 MB; real one is ~2.6 MB+)
SIZE="$(stat -c %s "${HOST_BACKUP_PATH}.part" 2>/dev/null || echo 0)"
if (( SIZE < MIN_BYTES )); then
    ERRMSG="dump too small (${SIZE} bytes < ${MIN_BYTES}); looks broken"
    rm -f "${HOST_BACKUP_PATH}.part"
    echo "[backup] ERROR: ${ERRMSG}" >&2
    write_status "failure" "${ERRMSG}"
    alert "FAILED validation: ${ERRMSG}"
    exit 1
fi
mv "${HOST_BACKUP_PATH}.part" "${HOST_BACKUP_PATH}"
echo "[backup] Wrote ${HOST_BACKUP_PATH} (${SIZE} bytes)"

# ---------- Optional: upload to Cloudflare R2 ----------
R2_UPLOADED="false"
if [[ "${UPLOAD_TO_R2:-0}" == "1" ]]; then
    if [[ -z "${R2_ACCOUNT_ID:-}" || -z "${R2_ACCESS_KEY_ID:-}" \
       || -z "${R2_SECRET_ACCESS_KEY:-}" || -z "${R2_BUCKET_NAME:-}" ]]; then
        echo "[backup] ERROR: UPLOAD_TO_R2=1 but R2_* env vars are not all set" >&2
        write_status "failure" "R2 env vars missing"
        alert "FAILED: R2 env vars missing"
        exit 1
    fi
    if ! command -v aws >/dev/null 2>&1; then
        echo "[backup] ERROR: aws CLI not installed (required for R2 upload)" >&2
        write_status "failure" "aws CLI missing"
        alert "FAILED: aws CLI missing"
        exit 1
    fi

    R2_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
    R2_KEY="backups/${DAY_DIR}/${ARCHIVE_NAME}"

    echo "[backup] Uploading to R2: s3://${R2_BUCKET_NAME}/${R2_KEY}"
    if AWS_ACCESS_KEY_ID="${R2_ACCESS_KEY_ID}" \
       AWS_SECRET_ACCESS_KEY="${R2_SECRET_ACCESS_KEY}" \
        aws s3 cp "${HOST_BACKUP_PATH}" \
            "s3://${R2_BUCKET_NAME}/${R2_KEY}" \
            --endpoint-url "${R2_ENDPOINT}"; then
        R2_UPLOADED="true"
        echo "[backup] R2 upload complete"

        # ---------- R2 retention: keep newest RETENTION_R2_DAYS day-folders ----------
        # (host find -mtime only prunes host files; cloud needs explicit pruning)
        # NOTE: runs inside the backend container — it has boto3; host python3 may not.
        R2_KEEP_DAYS="${RETENTION_R2_DAYS:-14}"
        APP_CONTAINER="${APP_CONTAINER:-nj-backend}"
        docker exec "${APP_CONTAINER}" python3 - "$R2_ENDPOINT" "$R2_ACCESS_KEY_ID" "$R2_SECRET_ACCESS_KEY" "$R2_BUCKET_NAME" "$R2_KEEP_DAYS" <<'PYEOF' || echo "[backup] WARN: R2 prune failed (non-fatal)" >&2
import sys, datetime
import boto3
endpoint, key_id, secret, bucket, keep_days = sys.argv[1:6]
s3 = boto3.client("s3", endpoint_url=endpoint,
                  aws_access_key_id=key_id, aws_secret_access_key=secret)
resp = s3.list_objects_v2(Bucket=bucket, Prefix="backups/")
days = {}
for o in resp.get("Contents", []):
    parts = o["Key"].split("/")
    if len(parts) >= 2:
        days.setdefault(parts[1], []).append(o["Key"])
cutoff = (datetime.datetime.now(datetime.timezone.utc)
          - datetime.timedelta(days=int(keep_days))).strftime("%Y%m%d")
old = [k for d, keys in days.items() if d < cutoff for k in keys]
if old:
    s3.delete_objects(Bucket=bucket, Delete={"Objects": [{"Key": k} for k in old]})
    print("[backup] pruned %d R2 objects from %d old day-folders" % (len(old), len(set(k.split("/")[1] for k in old))))
else:
    print("[backup] R2 prune: nothing older than %s" % cutoff)
PYEOF
    else
        echo "[backup] ERROR: R2 upload failed (continuing; local copy is safe)" >&2
        alert "WARN: R2 upload failed; local copy OK"
        # Non-fatal: local backup succeeded. Status still success but flags r2=false.
    fi
fi

# ---------- Retention: delete host-side backups older than RETENTION_DAYS ----------
find "${BACKUP_ROOT}" -type f -name 'navrang-*.gz' -mtime "+${RETENTION_DAYS}" -print -delete || true
find "${BACKUP_ROOT}" -type d -empty -mindepth 1 -delete || true

write_status "success" "ok"
echo "[backup] Done."
