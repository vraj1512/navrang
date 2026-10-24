#!/usr/bin/env bash
#
# Navrang one-command deploy.
#
#   bash deploy.sh                 # deploy origin/main to this host
#   bash deploy.sh --dry-run       # show what would happen, change nothing
#   bash deploy.sh --verify-only   # re-run the post-deploy health checks
#   bash deploy.sh --rollback      # flip back to the last rollback tag, no rebuild
#   bash deploy.sh --allow-dirty-version-file
#                                  # discard ONLY frontend/public/VERSION, then proceed
#
# Run this ON THE VPS, from ~/navrang.
#
# This is deliberately conservative: it ABORTS on anything ambiguous rather
# than "fixing" it. Read docs/DEPLOYMENT_RUNBOOK.md for the reasoning.
#
# Hard rules enforced here (learned from real incidents):
#   * Never `docker compose down -v`. Never touch the mongodb-data volume.
#   * Build ONE service at a time. The Aug 28 incident: a `--no-cache` build of
#     both services at once starved the host, mongod's healthcheck could not
#     spawn, and a recovery attempt destroyed the data volume.
#   * `restart` != `recreate`. scheduler + radhika-rates share the backend
#     image, so a subset `up -d` leaves them running old code.
#   * The scheduler does not release its Redis lock on SIGTERM, so stop the
#     workers and clear the lock BEFORE recreating, or it crash-loops for ~60s.
#   * This host runs other stacks (gattuwala-*, yugm-*, navrang1-*, auraportal-*,
#     strixlab-*). This script only ever touches the compose project `navrang`.
#
set -Eeuo pipefail

cd "$(dirname "$0")"
export COMPOSE_PROJECT_NAME=navrang

# ---------------------------------------------------------------- constants --
BACKEND_IMAGE=navrang-backend
FRONTEND_IMAGE=navrang-frontend
DOCKER_INSPECT_FMT='{{.State.Health.Status}}'
DOCKER_RESTART_FMT='{{.RestartCount}}'
MIN_AVAILABLE_MB=500
HEALTH_WAIT_SECONDS=120
BOOT_HEALTH_SECONDS=90      # poll /health for HTTP 200 before claiming success
BOOT_HEALTH_INTERVAL=3      # seconds between /health attempts
BOOT_SETTLE_SECONDS=10      # re-check RestartCount after this settle window
VERSION_FILE="frontend/public/VERSION"

# -------------------------------------------------------------------- output --
if [ -t 1 ]; then
  B=$'\033[1;34m'; R=$'\033[1;31m'; G=$'\033[1;32m'; Y=$'\033[1;33m'; Z=$'\033[0m'
else
  B=""; R=""; G=""; Y=""; Z=""
fi
log()  { printf '\n%s==> %s%s\n' "$B" "$*" "$Z"; }
warn() { printf '%s  ! %s%s\n'   "$Y" "$*" "$Z" >&2; }
die()  { printf '\n%sABORT: %s%s\n' "$R" "$*" "$Z" >&2; exit 1; }
ok()   { printf '%s  ok %s%s\n'  "$G" "$*" "$Z"; }

DRY_RUN=0
MODE=deploy
ALLOW_DIRTY_VERSION=0
# 1 = a failed boot proof is fatal (see boot_fail). --rollback sets this to 0 so
# recovering from a bad deploy is never blocked by the check that flagged it.
STRICT_BOOT=1

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run)                  DRY_RUN=1 ;;
    --verify-only)              MODE=verify ;;
    --rollback)                 MODE=rollback ;;
    --allow-dirty-version-file) ALLOW_DIRTY_VERSION=1 ;;
    -h|--help)                  sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *)                          die "unknown argument: $1 (try --help)" ;;
  esac
  shift
done

# Run a command, or print it when --dry-run.
run() {
  if [ "$DRY_RUN" = 1 ]; then
    printf '  [dry-run] %s\n' "$*"
  else
    "$@"
  fi
}

# ------------------------------------------------------------------ helpers --
health_of() {
  docker inspect -f "$DOCKER_INSPECT_FMT" "$1" 2>/dev/null || echo "missing"
}

require_healthy() {
  local c="$1"
  local s; s="$(health_of "$c")"
  [ "$s" = healthy ] || die "$c is not healthy (state: $s)"
  ok "$c healthy"
}

wait_healthy() {
  local c="$1" deadline=$(( SECONDS + HEALTH_WAIT_SECONDS ))
  while [ "$SECONDS" -lt "$deadline" ]; do
    [ "$(health_of "$c")" = healthy ] && { ok "$c healthy"; return 0; }
    sleep 2
  done
  die "$c did not become healthy within ${HEALTH_WAIT_SECONDS}s"
}

# Wait for a line to appear in a container's log. Containers without a
# healthcheck (scheduler, radhika-rates) can only be judged this way, and they
# log their ready line a few seconds after starting, so a single check races.
wait_for_log() {
  local c="$1" pattern="$2" deadline=$(( SECONDS + HEALTH_WAIT_SECONDS ))
  while [ "$SECONDS" -lt "$deadline" ]; do
    if docker logs "$c" --since 10m 2>&1 | grep -q "$pattern"; then
      return 0
    fi
    sleep 2
  done
  return 1
}

# Restart count is a different field from DOCKER_INSPECT_FMT (which is health).
# A missing container reports "missing" instead of aborting under `set -e`.
restarts_of() {
  docker inspect -f "$DOCKER_RESTART_FMT" "$1" 2>/dev/null || echo "missing"
}

# Poll until /health answers HTTP 200. `curl -fsS` fails on any non-2xx, so this
# proves the app is serving, not merely that the container was created.
wait_health_ok() {
  local deadline=$(( SECONDS + BOOT_HEALTH_SECONDS ))
  while [ "$SECONDS" -lt "$deadline" ]; do
    if curl -fsS --max-time 5 http://127.0.0.1:8000/health >/dev/null 2>&1; then
      return 0
    fi
    sleep "$BOOT_HEALTH_INTERVAL"
  done
  return 1
}

# The one place a failed boot is reported. Fatal for deploy/verify; during
# --rollback (STRICT_BOOT=0) it is advisory so a flapping old image cannot be
# mistaken for a fresh deploy failure.
boot_fail() {
  if [ "$STRICT_BOOT" = 1 ]; then
    printf '\n%s==> DEPLOY FAILED: %s%s\n' "$R" "$*" "$Z" >&2
    warn "last 40 lines of nj-backend logs:"
    docker logs nj-backend --tail 40 2>&1 || true
    exit 1
  fi
  warn "rollback boot check: $*"
  return 0
}

redis_password() {
  # Prefer the environment, fall back to .env. Never echo the value.
  if [ -n "${REDIS_PASSWORD:-}" ]; then printf '%s' "$REDIS_PASSWORD"; return; fi
  [ -f .env ] && grep -m1 '^REDIS_PASSWORD=' .env | cut -d= -f2- || true
}

redis_del() {
  # Delete a key in nj-redis. Safe to call when the key is absent.
  local key="$1" pw; pw="$(redis_password)"
  if [ -z "$pw" ]; then warn "REDIS_PASSWORD not found; skipping del $key"; return 0; fi
  docker exec nj-redis redis-cli -a "$pw" --no-auth-warning del "$key" >/dev/null 2>&1 || true
}

clear_worker_locks() {
  # See header: the scheduler cannot release its own lock on SIGTERM.
  # Only ever called while both workers are stopped.
  redis_del scheduler:global_lock
  redis_del job_lock:radhika_gold_rates
}

# --------------------------------------------------------------- VERIFY ONLY --
do_verify() {
  local expect="${1:-}"
  log "Verifying (expect /VERSION = ${expect:-<any>})"

  # mongodb/redis were checked before the switch, so they must still be healthy.
  require_healthy nj-mongodb
  require_healthy nj-redis
  # backend/frontend were just recreated, so give them the full grace window.
  wait_healthy nj-backend
  wait_healthy nj-frontend

  # Boot proof: `docker compose up -d` returning 0 only means the container was
  # created. A NameError crash-loops the app while Docker keeps restarting it, so
  # success is proven from outside: poll /health for HTTP 200, require a zero
  # restart count, then re-check after a settle window to catch a crash-loop
  # rather than a single lucky boot.
  log "Proving the app actually booted (health + restart count)"
  if ! wait_health_ok; then
    boot_fail "/health never returned HTTP 200 within ${BOOT_HEALTH_SECONDS}s"
  fi
  ok "backend answering HTTP 200 on /health"

  local boot_restarts
  boot_restarts="$(restarts_of nj-backend)"
  [ "$boot_restarts" = 0 ] \
    || boot_fail "nj-backend RestartCount=$boot_restarts right after boot (expected 0)"
  sleep "$BOOT_SETTLE_SECONDS"
  boot_restarts="$(restarts_of nj-backend)"
  [ "$boot_restarts" = 0 ] \
    || boot_fail "nj-backend is crash-looping (RestartCount=$boot_restarts after ${BOOT_SETTLE_SECONDS}s)"
  ok "nj-backend stable (restarts=0 after ${BOOT_SETTLE_SECONDS}s)"

  local health
  health="$(curl -fsS --max-time 15 http://127.0.0.1:8000/health || true)"
  echo "  /health: $health"
  echo "$health" | grep -q '"status":"ok"' || die "/health is not ok"
  echo "$health" | grep -q '"scheduler":"stale"' && die "/health reports the scheduler as stale"

  # The scheduler has no healthcheck: judge it by logs and restart count.
  local slog restarts
  if ! wait_for_log nj-scheduler "Scheduler started with"; then
    docker logs nj-scheduler --tail 30 2>&1 || true
    die "nj-scheduler never logged 'Scheduler started with ...' within ${HEALTH_WAIT_SECONDS}s"
  fi
  slog="$(docker logs nj-scheduler --since 10m 2>&1 || true)"
  echo "$slog" | grep -q "Scheduler lock not acquired; exiting" \
    && warn "scheduler lost the Redis lock race (it will retry)"
  restarts="$(docker inspect -f '{{.RestartCount}}' nj-scheduler 2>/dev/null || echo 0)"
  [ "$restarts" -le 2 ] || die "nj-scheduler is restart-looping (RestartCount=$restarts)"
  ok "scheduler started (restarts=$restarts)"

  docker logs nj-radhika-rates --since 10m 2>&1 | grep -qi "traceback" \
    && die "nj-radhika-rates logged a traceback"
  ok "radhika worker clean"

  local served
  served="$(curl -fsS --max-time 15 http://127.0.0.1:3000/VERSION || echo '<unreachable>')"
  echo "  served /VERSION: $served"
  if [ -n "$expect" ] && [ "$served" != "$expect" ]; then
    boot_fail "frontend serves /VERSION=$served but we deployed $expect (was GIT_SHA exported before the build?)"
  fi

  # End-to-end through the public edge (host nginx in front of the containers).
  curl -fsS --max-time 20 https://api.nj.zexus.co/health | grep -q '"status":"ok"' \
    || die "public API health check failed"
  ok "public api.nj.zexus.co healthy"
  if [ -n "$expect" ]; then
    curl -fsS --max-time 20 https://nj.zexus.co/VERSION | grep -qx "$expect" \
      || die "public site /VERSION does not match $expect"
    ok "public site serving $expect"
  fi

  log "VERIFY OK"
}

# ------------------------------------------------------------------ ROLLBACK --
do_rollback() {
  log "Rollback to the last rollback tag (no rebuild)"
  for img in "$BACKEND_IMAGE" "$FRONTEND_IMAGE"; do
    docker image inspect "${img}:rollback" >/dev/null 2>&1 \
      || die "${img}:rollback does not exist; cannot roll back automatically"
  done

  run docker tag "${BACKEND_IMAGE}:rollback"  "${BACKEND_IMAGE}:latest"
  run docker tag "${FRONTEND_IMAGE}:rollback" "${FRONTEND_IMAGE}:latest"

  log "Quiescing workers and clearing their locks"
  run docker compose stop scheduler radhika-rates
  [ "$DRY_RUN" = 1 ] || clear_worker_locks

  run docker compose up -d backend scheduler radhika-rates frontend
  # Rollback is recovery, so the boot proof in do_verify is advisory here: a
  # flapping old image must not block the rollback that is trying to fix things.
  STRICT_BOOT=0
  [ "$DRY_RUN" = 1 ] || do_verify ""
  log "ROLLBACK DONE"
}

if [ "$MODE" = verify ]; then do_verify ""; exit 0; fi
if [ "$MODE" = rollback ]; then do_rollback; exit 0; fi

# ================================================================ DEPLOY =====
log "Pre-flight checks (abort, never auto-fix)"

[ -f docker-compose.yml ] || die "docker-compose.yml not found; run this from ~/navrang"
command -v docker >/dev/null || die "docker not found"

# 1. Tracked dirt would block or complicate `git pull`.
DIRTY="$(git status --porcelain --untracked-files=no || true)"
if [ -n "$DIRTY" ]; then
  echo "$DIRTY"
  if [ "$DIRTY" = " M $VERSION_FILE" ] && [ "$ALLOW_DIRTY_VERSION" = 1 ]; then
    warn "discarding $VERSION_FILE only (--allow-dirty-version-file)"
    run git checkout -- "$VERSION_FILE"
  else
    die "tracked changes present. Commit them, or pass --allow-dirty-version-file if the ONLY change is $VERSION_FILE.
     Never blanket 'git checkout -- .' here: it can discard someone else's work."
  fi
fi
ok "working tree clean (untracked files ignored)"

# 2. Must fast-forward to origin/main. Unpushed local work will not deploy.
git fetch --prune origin
git merge-base --is-ancestor HEAD origin/main \
  || die "this branch has diverged from origin/main; resolve it before deploying"

# 3. Host memory headroom (the Aug 28 rule).
AVAIL_MB="$(free -m | awk '/^Mem:/{print $7}')"
[ "${AVAIL_MB:-0}" -ge "$MIN_AVAILABLE_MB" ] \
  || die "only ${AVAIL_MB}MB available; a build here can starve mongod (Aug 28 incident)"
ok "host has ${AVAIL_MB}MB available"

# 4. Dependencies must be healthy before we touch anything.
require_healthy nj-mongodb
require_healthy nj-redis

PREV_SHA="$(git rev-parse --short HEAD)"

# 5. Rollback point, captured BEFORE anything changes.
log "Tagging rollback point ($PREV_SHA)"
DEPLOY_TAG="deploy-$(date +%Y%m%d-%H%M)"
run docker tag "${BACKEND_IMAGE}:latest"  "${BACKEND_IMAGE}:${DEPLOY_TAG}"
run docker tag "${FRONTEND_IMAGE}:latest" "${FRONTEND_IMAGE}:${DEPLOY_TAG}"
run docker tag "${BACKEND_IMAGE}:latest"  "${BACKEND_IMAGE}:rollback"
run docker tag "${FRONTEND_IMAGE}:latest" "${FRONTEND_IMAGE}:rollback"

# 6. Pull.
log "Pulling origin/main"
run git pull --ff-only origin main
NEW_SHA="$(git rev-parse --short HEAD)"
# Exporting GIT_SHA is what makes the served /VERSION equal a real commit
# instead of a build timestamp (see docs/DEPLOYMENT_RUNBOOK.md).
export GIT_SHA="$NEW_SHA"
echo "  deploying $NEW_SHA (was $PREV_SHA)"

if [ "$NEW_SHA" = "$PREV_SHA" ]; then
  # The git revision not moving does NOT mean the images are current: someone may
  # have pulled already, or an earlier build may not have exported GIT_SHA (which
  # leaves /VERSION as a timestamp). Ask the running frontend what it actually is.
  SERVED_BEFORE="$(curl -fsS --max-time 10 http://127.0.0.1:3000/VERSION 2>/dev/null || true)"
  if [ -n "$SERVED_BEFORE" ] && [ "$SERVED_BEFORE" != "$NEW_SHA" ]; then
    echo "  live /VERSION is '$SERVED_BEFORE'; the running images are stale, rebuilding"
  else
    warn "origin/main has not moved and live /VERSION already matches $NEW_SHA"
    warn "this rebuild is a no-op for code (use --dry-run to check first)"
  fi
fi

# 7. Backup reminder when backend/ changed.
CHANGED="$(git diff --name-only "$PREV_SHA".."$NEW_SHA" 2>/dev/null || true)"
BACKEND_CHANGED=0
echo "$CHANGED" | grep -q '^backend/' && BACKEND_CHANGED=1
if [ "$BACKEND_CHANGED" = 1 ]; then
  log "backend/ changed: newest backup on disk"
  ls -1dt /var/backups/navrang/*/ 2>/dev/null | head -1 || warn "no /var/backups/navrang snapshot found"
fi

# 8. Build ONE service at a time (Aug 28 rule).
log "Building backend image (used by backend + scheduler + radhika-rates)"
run docker compose build backend
log "Building frontend image (/VERSION will be stamped $GIT_SHA)"
run docker compose build frontend

# 9. Switch. Stop workers first so the scheduler lock can be cleared safely.
log "Quiescing workers and clearing their Redis locks"
run docker compose stop scheduler radhika-rates
[ "$DRY_RUN" = 1 ] || clear_worker_locks

log "Recreating backend, scheduler, radhika-rates, frontend"
run docker compose up -d backend scheduler radhika-rates frontend

# 10. Verify.
[ "$DRY_RUN" = 1 ] && { log "DRY RUN complete; nothing was changed"; exit 0; }

do_verify "$NEW_SHA"

if [ "$BACKEND_CHANGED" = 1 ] || [ -n "$CHANGED" ]; then
  log "Tagging the repo at this deploy point"
  git tag "$DEPLOY_TAG" >/dev/null 2>&1 || warn "git tag $DEPLOY_TAG already exists"
  git push origin "$DEPLOY_TAG" >/dev/null 2>&1 || warn "could not push tag $DEPLOY_TAG (not fatal)"
fi

log "DEPLOY OK: $NEW_SHA"
echo "  rollback tag: $DEPLOY_TAG"
echo "  to undo:      bash deploy.sh --rollback"
