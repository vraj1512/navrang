#!/usr/bin/env bash
#
# Navrang Server Snapshot Collector (v1, 2026-09-16)
# ---------------------------------------------------
# Captures host + Docker + cron + service state to a JSON file that the
# System Ops Portal (/system-ops in the web app) displays.
#
# Designed to run from cron every 5 minutes as root:
#   */5 * * * * /home/ubuntu/navrang/backend/scripts/collect_server_snapshot.sh
#
# Output: /home/ubuntu/navrang/server_snapshots/snapshot.json (atomic rename)
# Keeps the last SNAPSHOT_KEEP (default 288 ~= 24h at 5-min cadence).

set -uo pipefail

OUT_DIR="${SNAPSHOT_DIR:-/home/ubuntu/navrang/server_snapshots}"
OUT_FILE="${OUT_DIR}/snapshot.json"
KEEP="${SNAPSHOT_KEEP:-288}"

mkdir -p "${OUT_DIR}"

TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# ---------- Docker containers ----------
DOCKER_CONTAINERS="$(docker ps -a --format '{{.Names}}\t{{.Status}}\t{{.Image}}' 2>/dev/null | python3 -c '
import sys, json
rows = []
for line in sys.stdin:
    parts = line.rstrip("\n").split("\t")
    if len(parts) == 3:
        rows.append({"name": parts[0], "status": parts[1], "image": parts[2]})
print(json.dumps(rows))' 2>/dev/null || echo '[]')"

# ---------- Disk usage (all real filesystems) ----------
DISK="$(df -h --output=target,size,used,avail,pcent -x tmpfs -x devtmpfs 2>/dev/null | tail -n +2 | python3 -c '
import sys, json
rows = []
for line in sys.stdin:
    parts = line.split()
    if len(parts) == 5:
        rows.append({"mount": parts[0], "size": parts[1], "used": parts[2], "avail": parts[3], "use_pct": parts[4]})
print(json.dumps(rows))' 2>/dev/null || echo '[]')"

# ---------- Memory ----------
MEM_TOTAL_KB="$(grep MemTotal /proc/meminfo 2>/dev/null | awk "{print \$2}")"
MEM_AVAIL_KB="$(grep MemAvailable /proc/meminfo 2>/dev/null | awk "{print \$2}")"

# ---------- Load ----------
LOAD1="$(cut -d" " -f1 /proc/loadavg 2>/dev/null)"
UPTIME_S="$(awk "{print int(\$1)}" /proc/uptime 2>/dev/null)"

# ---------- Crontab entries (root + ubuntu), secrets never included ----------
ROOT_CRON="$(crontab -l 2>/dev/null | grep -v "^#" | grep -v "^$" | head -20)"
UBUNTU_CRON="$(crontab -u ubuntu -l 2>/dev/null | grep -v "^#" | grep -v "^$" | head -20)"

# ---------- Last backup status (written by backup_mongo.sh v2) ----------
BACKUP_STATUS_FILE="/var/backups/navrang/last_backup.json"
LAST_BACKUP="{\"status\": \"unknown\", \"timestamp\": null}"
if [[ -r "${BACKUP_STATUS_FILE}" ]]; then
    LAST_BACKUP="$(cat "${BACKUP_STATUS_FILE}")"
elif [[ -d /var/backups/navrang ]]; then
    # Fallback: newest host backup dir (pre-v2 compatibility)
    NEWEST="$(ls -1 /var/backups/navrang 2>/dev/null | grep -E "^2026" | sort | tail -1)"
    [[ -n "${NEWEST}" ]] && LAST_BACKUP="{\"status\": \"unknown\", \"timestamp\": \"${NEWEST}\"}"
fi

# ---------- Backup dir inventory ----------
BACKUP_COUNT="$(find /var/backups/navrang -name "navrang-*.gz" -size +1M 2>/dev/null | wc -l | tr -d " ")"
NEWEST_BACKUP_DIR="$(ls -1 /var/backups/navrang 2>/dev/null | grep -E "^2026" | sort | tail -1)"

# ---------- Patching / reboot required? ----------
REBOOT_REQ="false"
[[ -f /var/run/reboot-required ]] && REBOOT_REQ="true"

# ---------- Compose JSON with python (safe quoting) ----------
python3 - "$OUT_FILE" "$TS" "$DOCKER_CONTAINERS" "$DISK" "$MEM_TOTAL_KB" "$MEM_AVAIL_KB" "$LOAD1" "$UPTIME_S" "$REBOOT_REQ" "$BACKUP_COUNT" "$NEWEST_BACKUP_DIR" <<'PYEOF'
import sys, json, os

out_file, ts, containers, disk, mem_total, mem_avail, load1, uptime_s, reboot_req, backup_count, newest_dir = sys.argv[1:12]

def _safe_json(s, fallback):
    try:
        return json.loads(s)
    except Exception:
        return fallback

doc = {
    "collected_at": ts,
    "docker_containers": _safe_json(containers, []),
    "disk": _safe_json(disk, []),
    "memory": {
        "total_kb": int(mem_total) if mem_total.isdigit() else None,
        "available_kb": int(mem_avail) if mem_avail.isdigit() else None,
    },
    "load_1m": float(load1) if load1.replace(".", "", 1).isdigit() else None,
    "uptime_seconds": int(float(uptime_s)) if uptime_s else None,
    "reboot_required": reboot_req == "true",
    "backups": {
        "host_archive_count": int(backup_count) if backup_count.isdigit() else 0,
        "newest_day_dir": newest_dir or None,
        "last_backup": _safe_json(open("/var/backups/navrang/last_backup.json").read(), {"status": "unknown"}) if os.path.exists("/var/backups/navrang/last_backup.json") else {"status": "unknown"},
    },
    "cron": {
        "root": "see snapshot.raw.txt",
        "ubuntu": "see snapshot.raw.txt",
    },
}

# Unique temp name: a slow run must never move another run's temp file.
tmp = f"{out_file}.{os.getpid()}.tmp"
with open(tmp, "w") as f:
    json.dump(doc, f, indent=1)
os.replace(tmp, out_file)
PYEOF
RC=$?

# ---------- Raw cron lines to a sidecar file (easy to eyeball) ----------
{
    echo "# collected ${TS}"
    echo "# --- root crontab (active lines) ---"
    echo "${ROOT_CRON}"
    echo "# --- ubuntu crontab (active lines) ---"
    echo "${UBUNTU_CRON}"
} > "${OUT_DIR}/snapshot.raw.txt" 2>/dev/null

# ---------- Prune old snapshots ----------
ls -1t "${OUT_DIR}"/snapshot-*.json 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f
# Keep a rolling history file per run too
cp "${OUT_FILE}" "${OUT_DIR}/snapshot-$(date -u +%Y%m%dT%H%M%SZ).json" 2>/dev/null
ls -1t "${OUT_DIR}"/snapshot-*.json 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f

exit $RC
