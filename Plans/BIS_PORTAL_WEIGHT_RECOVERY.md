# BIS Portal Weight Recovery — System Plan (2026-11-22)

## Problem
BIS Care's public `getHUID` lookup returns `weight: NA` for ~940 Navrang HUIDs
(pre photo-capture articles, 2021→2026). Verification therefore skipped the
weight check entirely (e.g. tag RN 15173: HUID verified, weight never checked).

## Key discovery
The jeweller's **delivery vouchers** on the Manak portal
(`huid.manakonline.in`) list every HUID with its exact hallmarking weight.
Every no-weight verification doc already stores `bis.job_no` + `bis.request_no`,
so the voucher can be fetched directly — no date matching needed.
Verified live: all 940 no-weight HUIDs matched a voucher row (255 vouchers).

## Verified portal contract (pure httpx, no browser needed)
1. `GET /MANAK/eBISLogin` → csrf from `<input id="csrf" value="...">`.
2. `POST /MANAK/getCaptcha` body `token=<csrf>` (X-Requested-With) →
   URL-encoded base64 PNG. **Captcha is single-use**; fresh one per attempt.
3. Credential encryption: `b = b64(v); s = b[:2]+'B'+b[2:]`;
   `GET /MANAK/Jcrypt?stString_p=<s>` → encrypted string (plain text body).
4. `POST /MANAK/login` form: `email`, `password` (both Jcrypt'd), `count=""`,
   `csrf`, `captcha`. Success = HTTP 200 containing `JewellerHM` (not a redirect).
5. **Cookie quirk:** server sets `sid` twice (path `/` stale + `/MANAK` real).
   Keep only `/MANAK`-path cookies after login or everything hits
   `/MANAK/sessionExpire`.
6. `GET /MANAK/JewellerHM` (no params) establishes outlet context.
7. Voucher: `GET /MANAK/AHCDeliveryVoucherViewPage?requestNo=<b64>&jobNo=<b64>
   &material=<b64>&Ecmlno=<b64 cml>&EoutletId=<b64 outlet>` → HTML table with
   header `HUID`; rows `[S No., Item Category, No Of Unit, HUID, Weight(Gms)]`.
8. Recent jobs JSON: `POST /MANAK/CompletedArticlesJewellerDate`
   `fromDate/toDate` (≤15 days) → `[{jobNo, requestNo, materialCategory, ...}]`.

Captcha solving: existing AI vision stack (`ai_vision_service`), 6 lowercase
alnum chars, ~5/6 read accuracy → 3 login attempts.

## Architecture
- `backend/app/services/bis_portal_service.py` — login (3 captcha attempts),
  cookie fix, voucher parse, 24h per-job weight cache, bulk helper (0.4s
  spacing), settings in `bis_portal_settings` (Fernet-encrypted password,
  key from `BIS_PORTAL_SECRET` or JWT fallback), env fallbacks
  `BIS_PORTAL_USERNAME/PASSWORD/CML_NO/OUTLET_ID`.
- `routers/huid.py`:
  - `_recover_voucher_weight(doc)` — after any verify (live or cached) where
    found + own jeweller + weight None + job/request known. 7-day backoff on
    failure (`weight_recovery.status`: ok/not_on_voucher/unavailable/error).
    Fills `bis.weight_grams`, `bis.weight_source="delivery_voucher"`,
    recomputes mismatches. **Warn-only, never blocks, never raises.**
  - `_verification_summary` exposes `weight_source` + `weight_recovery`.
  - Admin endpoints: `GET portal/status`, `PUT portal/settings`,
    `POST portal/recover-weights` (old HUIDs button),
    `POST portal/sync-recent` (≤15 days; current+future HUIDs).
- Nightly `huid_nightly_recheck_job` extended: after stale rechecks, sweep up
  to 30 no-weight docs grouped by job → one voucher fetch per job.
- Frontend: weight "from delivery voucher" suffix in BisDetailModal +
  StockBisVerifyModal; admin "BIS Portal (weight recovery)" card in
  HUIDManager (status, credentials form, Recover old weights, Sync recent).

## Coverage: old / current / future
- **Old**: one-time scrape already recovered all 940 (CSV + backfill.json);
  `recover-weights` button re-runs it server-side any time.
- **Current**: any verify (stock entry, POS, ledger, bulk) self-heals a
  cached no-weight doc via the voucher fallback.
- **Future**: nightly sweep + `sync-recent` pulls new vouchers; newly
  hallmarked pieces get weights even before anyone types them.

## Safety
- Read-only against BIS (GET voucher pages, one login per session).
- Writes only to `huid_verifications` (+ new `bis_portal_settings`).
  `stock_items` / `huid_entries` never mutated.
- Portal outage/login failure degrades to today's behaviour (weight skipped),
  7-day backoff, never blocks saving or billing.