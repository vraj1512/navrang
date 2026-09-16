# Navrang ERP — Verified Issues Report (ELI5)
**Date:** 2026-09-16 | **Method:** Read-only. Live VPS inspected via SSH + MongoDB queries. Nothing was edited on the server or in the code.

> ### ✅ STATUS UPDATE (Sep 16, later same day): Issues 1, 2 (code-side), 3 (code-side) & 6 are FIXED
> - `backup_mongo.sh` v2 deployed (no `--oplog`, status file, webhook alerts, size validation, R2 prune)
> - Today's backup **succeeded**: 2.9 MB, gzip integrity PASS, uploaded to R2, `last_backup.json` written
> - **Restore drill on TODAY's backup: 29,490 documents restored, 0 failures**
> - All backups dated ≤ Sep 15 deleted per owner instruction (host dirs, Docker volume, R2 folders). Exactly ONE backup now exists everywhere: today's, proven restorable.
> - Snapshot collector cron (5 min) installed → feeds new **System Ops Portal** (`/system-ops`, admin sidebar)
> - `/api/system-ops/*` endpoints report REAL backup health (Issue 6 fixed — no more hardcoded success)
> - BONUS fix discovered during deploy: unknown-username login returned **500** due to a malformed 54-char dummy bcrypt hash in `auth.py`; now fixed to a clean 401.
> - **Issue 2 (code-side)**: all 5 live secrets in `SECURITY_AUDIT.md` redacted (commit `1bbe2dc0`). Key rotation on the VPS still required.
> - **Issue 3 (code-side)**: IE1 clear is now atomic (commit `d767b834`): audit log + invoice delete run in ONE MongoDB transaction. Nightly `book_consistency_check` job (03:30 IST) detects sold-stock orphans and feeds `GET /api/system-ops/consistency`. Healing the existing tag-14153 orphan still needs an owner decision.

**Your data today (verified live):**
- 255 invoices, ₹3,82,47,360 lifetime sales (excl. cancelled), oldest Apr 28 2026, newest today 18:17
- 872 stock items, ~4.7 kg live gold on shelves
- 261 customers, 43 suppliers, 294 settlements, 128 advances, 19,580 audit log entries
- 6 Docker containers all healthy (backend, frontend, mongodb, redis, scheduler, radhika-rates)
- VPS has 16 GB RAM free — healthy

---

## 🔴 ISSUE 1 — Backups silently broken since Aug 28 (MOST URGENT)

### ELI5
You hired a night guard to photocopy the shop ledger every night at 8:30pm and store the copy in a Cloudflare locker. The guard shows up every night, but for the last 20 nights he can't open the safe — and nobody told you. The log literally says "Failed" every night.

### Real example (from your server)
- Cron job exists and runs daily at 20:30 UTC: `/var/log/navrang-backup.log`
- 120 backup attempts since May 19. First **101 worked**. Then on **Aug 28** it broke, and **every run since has failed** (19 in a row).
- **Last good backup: Aug 27** (in `/var/backups/navrang/20260827/` and uploaded to R2 `s3://navratna-jewellers/backups/20260827/`)
- Every date folder after Aug 27 is **empty**.

### What is unprotected right now (created since the last good backup)
| Data | Count | Value |
|---|---|---|
| Invoices | **42** | **₹55,01,239** |
| Stock items created/changed | **163** | ~1.5+ kg gold movements |
| Advances | 13 | customer money |
| Settlements | 15 | supplier money |

If the VPS disk dies tonight, you lose 20 days of business records: 42 invoices worth ₹55 lakh, and the state of 163 gold pieces.

### Root cause (exact)
`backend/scripts/backup_mongo.sh` line ~63 uses:
```
mongodump --db navratna_production --archive=... --oplog --gzip
```
`--oplog` is only allowed when dumping the **entire server** (no `--db` flag). Your mongodump (v100.15.0) rejects the combination:
```
Failed: bad option: --oplog mode only supported on full dumps
```
Someone added `--oplog` (a good idea for consistency) without realizing it conflicts with `--db`.

### Secondary problem
No alert exists. The script fails silently into a log file nobody reads. A backup you don't test/monitor is Schrödinger's backup.

### Fix (30 min, no app code touched)
1. Remove `--oplog` (or drop `--db` to do full dumps), test one manual run, confirm the `.gz` lands and uploads to R2.
2. Add a failure alert: if the script fails, send a push/notification (you already have `notify_user()` and push infrastructure in the app) or a simple `curl` to a healthchecks.io URL.
3. Take one manual backup immediately after fixing, so the 20-day gap ends today.

### Risk
🔴 CRITICAL — a single disk failure or fat-fingered `docker compose` command (like the Aug 28 volume incident your own docker-compose comments describe) could destroy 20 days of ₹55L+ records **permanently**.

### ✅ Restore drill performed (Sep 16, the ultimate backup test)
A backup is only real if it can be restored. I spun up a **throwaway MongoDB** (isolated port, ephemeral, zero contact with production) inside the same container and restored the Aug 27 archive into it:
- **25,114 documents restored successfully, 0 failures**
- Restored counts verified: 303 invoices, 725 stock items, 236 customers, 16,063 audit entries
- Production stayed untouched throughout (255 invoices before and after), throwaway instance and all test artifacts fully destroyed afterwards.

**Meaning:** your Aug 27 backup is a genuine, restorable copy of your books. If disaster struck today, you could recover to Aug 27 — losing the 20 days, nothing more. After Fix 1 lands, this same drill should be run monthly.

---

## 🔴 ISSUE 2 — Live secrets sitting in a git-tracked file

### ELI5
You wrote a "list of everything wrong with our locks" document — and wrote the actual key codes on it. Then put it on a shelf everyone in the building can reach.

### Real example (verified, values not printed here)
`SECURITY_AUDIT.md` (389 lines) is **tracked in git** on the VPS (`git ls-files` confirms) and in your Mac `~/Downloads/navrang` copy. It contains **real, live values** for:
- `JWT_SECRET_KEY` (the key that signs every login session)
- `MONGO_ROOT_PASSWORD` (database superuser)
- `R2_SECRET_ACCESS_KEY` (Cloudflare storage — where your backups go!)
- `OPENAI_API_KEY` (costs money per use)
- `VAPID_PRIVATE_KEY` (push notifications)

Git history also contains a previously committed `.env` (commit `92b3c244`).

### Why it matters even though the repo is private (I checked — it returns 404, so it IS private today)
- This repo copy lives in your **Mac's Downloads folder**. Downloads folders get synced to Google Drive/iCloud, backed up casually, shared in screenshots, and are the first thing copied on a lost/stolen laptop.
- Anyone you ever add as a collaborator (or a future "make repo public" flip, or a leaked token) gets the keys to the database, the file storage, and every user session.
- The R2 secret is extra nasty: whoever has it can **delete your backups** before attacking the main DB.

### Fix (1 hour + key rotation)
1. Replace the real values in `SECURITY_AUDIT.md` with `REDACTED` placeholders (keep the good analysis).
2. Rotate the 5 secrets (new DB password, new JWT secret, new R2 keys, new OpenAI key, new VAPID pair). Your own audit doc lists rotation steps.
3. `git filter-repo` or accept history exposure (private repo → acceptable to just rotate) and add a CI guard that fails if secret-shaped strings get committed.

### Risk
🔴 CRITICAL (lowered by private repo) — one stolen laptop or one added collaborator = full system compromise including backups.

---

## 🟠 ISSUE 3 — Money operations are not atomic, and it already bit you once

### ELI5
When you sell a necklace, the computer has to update 3–4 books: mark the piece "sold", write the invoice, update the customer, write the audit line. It does these one at a time, like walking between desks. If the power cuts between desks, the books disagree forever. MongoDB has a "do all of it or nothing" feature (transactions) — your code only uses it in 10 of 54 routers.

### Real example (found in your live data)
- Stock item **tag 14153** ("FANCY PARA DOKIYA", IE1 firm) is marked **sold on Jul 26** and points to invoice `IE1/0191`.
- **That invoice does not exist anywhere in the database.** I searched by number, by id, by fuzzy match: zero results.
- Likely cause: the recent "admin Clear" feature that permanently deletes IE1 bills deleted the invoice but left the stock item pointing at it. The two writes were separate, so only one happened.
- Result today: you have a "sold" gold piece on the books with no invoice behind it — an audit and GST headache.

### The numbers
- Only **10 of 54** routers use MongoDB transactions (`with_transaction`).
- The riskiest offenders: `stock.py` (21 separate writes per sale flow: stock_items, huid_entries, audit, invoices), `settlements.py`, `supplier_returns.py`, `delivery.py`.
- Your replica set (rs0, PRIMARY) **supports transactions already** — the capability is there, the code just doesn't use it.

### Fix (2–4 days of careful work)
1. Heal the one orphan (tag 14153): either restore/recreate invoice IE1/0191 from the audit trail, or un-sell the item — needs your decision since IE1/0191 was deliberately cleared. **⏳ Awaiting owner decision.**
2. Wrap the sale flow (stock status flip + invoice write + HUID update) in one transaction, same for settlements and returns. **✅ DONE for IE1 clear (the exact flow that created the orphan): commit `d767b834`.** The finalize flow was already transactional; settlements/supplier_returns remain open.
3. Add a nightly consistency check job: "sold item with no invoice" should always be zero. **✅ DONE: `run_book_consistency_check` runs 03:30 IST, results in `GET /api/system-ops/consistency`.**

### Risk
🟠 HIGH — every future crash/deploy-timing issue can create new orphans in financial books.

---

## 🟠 ISSUE 4 — Invoice amounts stored as floats; one dirty value already in the books

### ELI5
Computers can't store 0.1 exactly (like writing ⅓ as 0.3333… forever). Money needs exact paise. Your system stores amounts as "wobbly" numbers (floats). Your own code even has TWO different rounding calculators — `billing.py` and `cashfree_payments.py` each have their own `_money()` function that rounds slightly differently.

### Real example (found in your live data)
- All **255 invoices** store `grand_total` as a float.
- Invoice **NJ/1/INV/0044** has `grand_total = 185118.72164` — five decimal places. That is not a possible amount in paise; it's float dust baked into a real invoice. It came from multiplying wobbly numbers (weight × rate × GST chain) and saving without proper rounding.
- I checked all 294 settlements and 128 advances: **clean so far**. The problem is forward-looking — every new invoice is a fresh dice roll.

### Why the two-calculators problem matters
When the customer pays via Cashfree, the receipt math (Cashfree router's calculator) can disagree with the invoice math (billing router's calculator) by a paisa. Disputes and mismatched books follow.

### Fix (2–3 days)
1. One shared money module using Python `Decimal` for all money math, used by billing, cashfree, orders, reports (a `money_utils.py` exists but isn't used everywhere).
2. A one-time script to round the dirty values (currently just 1 invoice) and store money as integers of paise or Decimal128 going forward.
3. Frontend: single shared calculation helper instead of per-page math (`POSNew.js` vs `invoiceCorrectionCalculations.js` vs backend).

### Risk
🟠 MEDIUM now, grows with every invoice. One dirty invoice today; thousands of future chances.

---

## 🟡 ISSUE 5 — "Two firms" is a story the data doesn't tell

### ELI5
Your docs (CLAUDE.md, CONTEXT.md) say NJ and IE1 are separate firms with separate inventories, and the code hand-writes the firm rule in 200+ places. But the actual data shows stock doesn't know about firms at all.

### Real example (found in your live data)
- **All 872 stock items have NO firm field.** Not NJ, not IE1 — nothing. The "firm-scoped inventory" in the docs doesn't exist in the data.
- IE1 has **155 invoices** (60% of your sales!) but **zero stock items** — IE1's gold exists only as lines inside invoices.
- 38 old invoices (Apr–May, all NJ) are missing `firm_id` too.
- The firm rule is enforced by hand-writing `if firm == "IE1"` checks in 25+ router files (202 occurrences). One missed check = Firm A's data shows up in Firm B's screen.

### Why it matters
- Stock reports can never be split by firm.
- Any future firm (a third entity?) means another 200 hand-written checks.
- The IE1 flow already needed special-case hacks (the `IE1/0191` orphan came from IE1's non-standard "clear bills" flow).

### Fix (1–2 days, needs your design decision first)
- Decision needed: should IE1 stock be tracked in `stock_items` like NJ? (Right now IE1 items skip stock entry entirely.)
- Then: backfill a `firm_id` on stock items (from supplier batch/invoice data where inferable), add a DB-level default of NJ, and centralize the firm filter in one helper instead of 200 inline checks.

### Risk
🟡 MEDIUM — correctness/auditability debt, no immediate money loss.

---

## 🔴 ISSUE 6 — The health dashboard lies about backups (found during validation)

### ELI5
The shop has a "everything is fine" light on the wall. It's not connected to anything — it's just painted green. Your admin SystemHub dashboard reads from `/system/health`, and that endpoint **hardcodes `backup_status: "success"`** without checking anything.

### Real example (verified live + code)
- Live probe: `/system/health` (admin-gated, 401 unauth) returns from this code in `backend/app/routers/health.py`:
```python
result = {
    "database_size": 0,
    "backup_status": "success",   # hardcoded — never checked
    "last_backup": None,          # never populated
    ...
}
```
- There is no code anywhere that reads real backup state, and `backup_mongo.sh` writes no status file.
- **This is exactly why 19 consecutive failed backup nights stayed invisible:** the one screen that should have shouted showed "success".

### Fix (part of Fix 1)
Make `/system/health` report real backup age (script writes a `last_backup.json` status file; endpoint reads it and reports `backup_status: "failing"` if age > 25 hours). That turns the painted-green light into a real one.

---

## ✅ What's healthy (verified, give yourself credit)
- **Audit trail works:** 19,580 entries in `audit_logs` — financial mutations are being logged.
- **MongoDB replica set** properly configured (rs0) — transactions available when code adopts them.
- **6/6 containers healthy**, 16 GB RAM free (the Aug 28 memory incident hasn't recurred).
- **CI exists** — GitHub Actions runs backend tests + frontend build on every push.
- **Security posture** mostly good: httpOnly cookies, CSRF, role checks, soft-delete, rate limiting, Redis password, Mongo not exposed to host.
- **Backup design** (nightly mongodump → host → Cloudflare R2) is the right architecture; it's just broken in one flag.

---

## Fix order recommendation

| # | Fix | Effort | Protects |
|---|---|---|---|
| 1 | Backup script flag + failure alert + manual backup now | 30 min | ₹55L of unbacked records |
| 2 | Scrub + rotate 5 leaked secrets | 1 hr | Whole system |
| 3 | Heal tag 14153 orphan + transactions for sale flow | 2–4 days | Book integrity |
| 4 | Decimal money unification + fix INV/0044 | 2–3 days | Every future invoice |
| 5 | Firm scoping backfill + central helper | 1–2 days | Audit correctness |

Issues 1 and 2 don't touch app behavior at all (script + doc changes), so they're safe to do immediately. Issues 3–5 touch live financial code and should each get a careful review + staging test before deploy, per your own CLAUDE.md safety rules.
