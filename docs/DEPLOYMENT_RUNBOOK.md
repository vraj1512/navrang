# Deployment Runbook — Blue-Green-ish Deploys on the Oracle VPS

Written after the Sep 21 review (finding #7: no staging + the Aug 28
incident where a `build --no-cache` of both services at once starved the
host of memory, mongod's healthcheck could not spawn, and the recovery
attempt destroyed the data volume).

This is NOT true blue-green (one VPS, one compose stack). It is a
disciplined sequence that gets the two properties that matter:

1. **New images are fully built BEFORE the running stack is touched.**
   The dangerous window is "old stack down + new image half-built on a
   memory-starved host". Building first removes it.
2. **Rollback is instant and never requires a rebuild.** Every deployed
   image is tagged with its git SHA; rolling back re-tags the previous
   SHA and `up -d`. No `--no-cache`, no build, no waiting.

---

## The sequence (run on the VPS via SSH)

```bash
ssh -i ~/Downloads/ssh-key-2026-03-22.key ubuntu@140.245.215.236
cd ~/navrang
```

### 0. Tag the CURRENT running state (before pulling anything)

```bash
DEPLOY_TAG="deploy-$(date +%Y%m%d-%H%M)"
git tag "$DEPLOY_TAG" && echo "rollback point: $DEPLOY_TAG"
docker tag navrang-backend:latest  "navrang-backend:${DEPLOY_TAG}"
docker tag navrang-frontend:latest "navrang-frontend:${DEPLOY_TAG}"
```

If this deploy goes wrong, `DEPLOY_TAG` is the exact world you are going
back to: same code, same images.

### 1. Backup (non-negotiable for any change touching backend/)

```bash
docker exec nj-mongodb mongosh -u navratna_admin -p "$MONGO_ROOT_PASSWORD" \
  --quiet --eval "db.adminCommand('fsync').ok"
# then trigger the app-level backup which lands in the navrang-backups volume:
curl -s -X POST http://127.0.0.1:8000/api/system/backup \
  -H "Authorization: Bearer $ADMIN_TOKEN" | head -c 300
```

(Or the nightly 20:30 UTC backup if you are deploying right after it and
nothing financial changed since. When in doubt, take a fresh one.)

### 2. Pull and build NEW images while the old stack still serves

```bash
git pull

# ONE SERVICE AT A TIME. NEVER two builds at once — this is the Aug 28 rule.
# Prefer a cached build (no --no-cache) unless Dockerfile or lockfiles changed:
docker compose build backend
docker compose build frontend
```

Check the host has headroom before building:

```bash
free -m   # if available < 500MB, stop and investigate first
```

If you truly need `--no-cache` (rare), do it for one service, `up -d` that
service, verify, and only then start the next service.

### 3. Switch (this is the only moment old code stops serving)

```bash
docker compose up -d backend scheduler radhika-rates   # backend + its workers
docker compose up -d frontend                          # when frontend changed too
```

`scheduler` and `radhika-rates` reuse the `navrang-backend` image, so they
restart with the backend, not separately.

### 4. Verify (2 minutes, do not skip)

```bash
docker compose ps                                  # all Up (healthy)
curl -s http://127.0.0.1:8000/health | python3 -m json.tool
docker compose logs --tail=50 backend              # no startup tracebacks
docker compose logs --tail=30 scheduler            # watchdog line: "Scheduler watchdog: healthy"
```

The `/health` response now includes `"scheduler": {...}` — if a job has
gone stale it reports `stale` and the whole status degrades. If MongoDB
says healthy but the API cannot reach it, the healthcheck grace in
docker-compose.yml (start_period 300s) gives WiredTiger recovery time;
wait before acting, and NEVER delete the data volume to "fix" a healthcheck.

### 5. Rollback (instant, no rebuild)

If verification fails and the cause is the new code:

```bash
# find the tag from step 0 (git tag -l 'deploy-*' | tail -3)
docker tag "navrang-backend:<DEPLOY_TAG>"  navrang-backend:latest
docker tag "navrang-frontend:<DEPLOY_TAG>" navrang-frontend:latest
docker compose up -d backend scheduler radhika-rates frontend
curl -s http://127.0.0.1:8000/health
```

Then `git checkout <DEPLOY_TAG>` (or `git revert`) locally, investigate,
and re-apply through the normal flow.

If the failure is a BAD MIGRATION / DATA problem (not just crashes):
do not restart repeatedly. Restore path: stop backend
(`docker compose stop backend scheduler radhika-rates`), restore the
step-1 backup into a NEW volume/container first, and involve the owner
before anything touches `mongodb-data`.

### 6. Push the tag (after a successful deploy)

```bash
git tag deploy-YYYYMMDD-HHMM   # from step 0
git push origin deploy-YYYYMMDD-HHMM
```

Deploy tags make "which code is in production?" answerable forever:
`git tag --contains <sha>`, `git describe --tags --match 'deploy-*'`.

---

## What still does NOT exist (honest gaps)

- **No staging environment.** This runbook reduces deploy risk; it does
  not replace a staging box. Next best step when budget allows: a ₹400/mo
  second VM running the same compose file against seeded data, so "build
  and verify" happens somewhere that is not production.
- **No image registry.** Tags live only on the VPS. If the VPS disk dies,
  images die with it; `deploy-*` git tags let you rebuild any historical
  state, but rebuilding takes minutes instead of the instant rollback.
- **MongoDB is a single replica set node.** Transactions work (rs0), but
  there is no second vote. The nightly backup + restore-drill is the
  data-loss boundary; practice the restore path once, calmly, not during
  an incident.
