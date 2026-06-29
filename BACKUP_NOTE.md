# Navrang Jewellers - Backup & Disaster Recovery

> **Status (verified on VPS, 2026-06-29): nightly backups ARE running.**
> The root crontab on the Oracle VPS runs the §3 line nightly at 20:30 UTC
> (2 AM IST). Daily gzip dumps land in `/var/backups/navrang/YYYYMMDD/`.
> R2 stores images and PDFs — it does **not** back up the database; these
> mongodump archives are the DB safety net.
>
> **If the cron is ever lost** (VPS rebuild, crontab wipe), re-install it with
> one idempotent command:
> ```bash
> bash ~/navrang/backend/scripts/setup_backup_cron.sh
> ```
>
> **Still open:** (1) the quarterly restore drill in §6 has never been run —
> a backup you have never restored is not yet a proven backup; (2) confirm the
> `UPLOAD_TO_R2=1` offsite copy is actually succeeding (check the log).

---

## 1. What needs backing up

| What                          | Where it lives                         | Backed up?      |
|-------------------------------|----------------------------------------|-----------------|
| MongoDB (orders, invoices, customers, advances, stock, ledger, settings) | `mongodb-data` Docker volume | **NO — manual only** |
| Uploaded images (POS items, vouchers, design refs) | Cloudflare R2 bucket | Yes (R2 redundancy) |
| Voucher / invoice PDFs        | Cloudflare R2 bucket                   | Yes (R2 redundancy, auto-deleted after 84 hours per `VOUCHER_RETENTION_HOURS`) |
| `mongo-keyfile` (replica set auth) | Host filesystem (Oracle VPS)      | Manual — keep an offline copy |
| `.env` (secrets)              | Host filesystem (Oracle VPS)           | Manual — keep an offline copy |

**Critical**: R2 protects file blobs from a single-disk failure but it does
**not** protect the database. A corrupted DB or a wrong `delete_many()`
permanently destroys business data unless mongodump backups exist.

---

## 2. Run a one-off backup right now

From the Oracle VPS host (where docker-compose runs):

```bash
# Export MONGO_ROOT_PASSWORD if it's not already in your shell
export $(grep -E '^(MONGO_ROOT_PASSWORD|DB_NAME|R2_)' /opt/navrang/.env | xargs)

# Local-only dump (writes to /var/backups/navrang/<date>/...)
sudo -E bash backend/scripts/backup_mongo.sh

# Local + Cloudflare R2 upload (recommended — offsite copy)
sudo -E UPLOAD_TO_R2=1 bash backend/scripts/backup_mongo.sh
```

The script:
1. Runs `mongodump --gzip --archive` inside `nj-mongodb`.
2. Copies the archive out to `/var/backups/navrang/YYYY-MM-DD/`.
3. Optionally uploads to `s3://${R2_BUCKET_NAME}/backups/YYYY-MM-DD/`.
4. Deletes host-side archives older than 14 days (`RETENTION_DAYS`).

---

## 3. Enable a daily 2 AM IST cron

```bash
sudo crontab -e
```

Add (adjust the path to where the repo is checked out on the VPS):

```cron
# Navrang nightly DB backup — 2 AM IST = 20:30 UTC
30 20 * * * cd /opt/navrang && \
  set -a && . /opt/navrang/.env && set +a && \
  UPLOAD_TO_R2=1 /opt/navrang/backend/scripts/backup_mongo.sh \
  >> /var/log/navrang-backup.log 2>&1
```

Verify it ran the next morning:

```bash
ls -lh /var/backups/navrang/$(date +%Y-%m-%d)/
tail -n 30 /var/log/navrang-backup.log
```

---

## 4. Disaster recovery — restore from a backup

```bash
# 1. Pick an archive
ls /var/backups/navrang/

# 2. Copy it into the running mongo container
ARCHIVE=navrang-navratna_production-20260430T203000Z.gz
docker cp /var/backups/navrang/2026-04-30/${ARCHIVE} nj-mongodb:/backup/

# 3. Restore (drops existing collections — be sure!)
docker exec -it nj-mongodb mongorestore \
  --username navratna_admin \
  --password "$MONGO_ROOT_PASSWORD" \
  --authenticationDatabase admin \
  --gzip --archive=/backup/${ARCHIVE} \
  --drop

# 4. Restart the API to clear caches
docker compose restart backend
```

Restoring **from R2** instead of a local file:

```bash
aws --endpoint-url https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com \
    s3 cp s3://${R2_BUCKET_NAME}/backups/2026-04-30/${ARCHIVE} ./
docker cp ./${ARCHIVE} nj-mongodb:/backup/
# ...then mongorestore as above
```

---

## 5. Recovery objectives

| Metric | Current (manual) | Target after cron is enabled |
|--------|------------------|------------------------------|
| RPO (max data loss) | days–weeks | ≤ 24 hours |
| RTO (time to restore) | hours | ≤ 30 minutes |

---

## 6. Quarterly drills

Once a quarter, **on a non-production machine**:

1. Spin up a throwaway MongoDB container.
2. `mongorestore` the latest backup into it.
3. Spot-check a recent invoice, a recent advance, and a stock item.
4. Record the date in this file.

Last drill: _never_ &nbsp;·&nbsp; Next due: _set after first drill_
