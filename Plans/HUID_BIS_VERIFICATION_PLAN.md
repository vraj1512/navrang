# HUID Live Verification — 10 Features Plan

Date: 2026-11-20 · Owner: Vraj · Status: approved for implementation (owner asked for plan + implement + deploy)
REA source: `~/rea-biscare/FINDINGS.md` (BIS Care APK decompile + live API replay, HUID 5C4BZ2 verified 3 ways).

## What exists today (VERIFIED against code + production)
- `huid_entries` (47 live docs): local HUID Manager ledger, CRUD in `backend/app/routers/huid.py`, page `frontend/src/pages/HUIDManager.js` at `/huid-manager`, module access `huid` (admin + staff-with-module).
- `stock_items` (1162 live, 791 with per-piece `huids[]`): `StockHuid` carries huid/weight/issue_date/centre/category/bis_july2026.
- `hallmark_dispatches` (4 live): send-to-centre and return-with-HUID flow already exists.
- **Gap: nothing talks to BIS.** All HUID data is hand-typed. No proof a code is real, no purity/weight cross-check, no sold/melted status.

## BIS contract (from REA, all VERIFIED)
- `POST https://apis.bis.gov.in/apipool/ecomm/api/login` JSON `{"email","password"}` (app credentials, env-overridable) → `{"token": JWT}`, TTL 3600s.
- `POST https://apis.bis.gov.in/apipool/ecomm/HUID/getHUID` `Authorization: Bearer`, JSON `{"uid":"XXXXXX"}` → 200 `{"message","data":[{...}]}`.
- Not-found = HTTP 200 with `data:[{"Status":"false"}]`. Expired token = 401 → relogin retry once. No pinning on these endpoints.
- Fields: purity ("22K916"), material, product, weight ("NA" pre photo-era), hallmark_date ("YYYY-MM-DD HH:MM:SS.S"), str_jwl_regno, hallmarked_by_name, str_outlet_name, str_ahc_name, str_ahc_regno, status (Available at Jeweller / Sold / Melted / Damaged / Melted/Damaged), job_no, num_request_no, huidurl/article/article2 image paths (base `https://mobile.manakonline.in/MANAK`, same bearer).

## The 10 features

| # | Feature | Backend | Frontend |
|---|---------|---------|----------|
| F1 | **BIS verify service** — shared token cache (55 min), 401 relogin retry, not-found detection, timeouts, env creds `BIS_API_EMAIL`/`BIS_API_PASSWORD` | `services/bis_huid_service.py` | — |
| F2 | **Verify endpoint + audit cache** — `POST /api/huid/verify/{huid}` (module access), stores normalized result + raw in `huid_verifications` (upsert per HUID), audit-logged, 24h fresh-cache to protect BIS rate limits, `?force=1` bypass | `routers/huid.py` | — |
| F3 | **Verify & autofill on HUID entry** — "Verify with BIS" button beside HUID input; fills weight/purity/category/issue_date/centre from BIS, shows verified badge; blocks save of codes BIS says are invalid (admin override) | verify endpoint | `HUIDManager.js` form |
| F4 | **Per-row verify badge** — verified / mismatch / not-found / unverified chip on each ledger row + last-checked time | list join with `huid_verifications` | `HUIDManager.js` table |
| F5 | **Mismatch detection** — compare BIS vs local: purity (22K916→916), weight ±0.01g (skip NA), issue date, centre (AHC name contains VAB/SHREEJI). Store `mismatches[]`, surface in UI | service compare fn | mismatch chip + detail popover |
| F6 | **Bulk verify** — `POST /api/huid/verify-bulk` (admin, max 25/call, 300ms spacing); "Verify all unverified" button with progress; nightly scheduler job re-checks stale (>7d) verifications, max 50/night | bulk endpoint + scheduler task | bulk button + progress toast |
| F7 | **Stock piece verify** — `POST /api/huid/verify-stock/{tag}` verifies every `huids[]` code on a stock item, returns per-piece BIS result + mismatch vs piece weight; badge in stock detail | stock-scoped endpoint | stock detail HUID section |
| F8 | **BIS status alerts (Sold/Melted/Damaged)** — verification stores BIS status; ledger + stock show blinking warning when BIS says Sold/Melted/Damaged but our stock is still in_stock (buy-back fraud guard); dashboard count endpoint | status in verify doc + `/huid/alerts` | alert banner + counter |
| F9 | **BIS article images** — authenticated proxy `GET /api/huid/image/{huid}?kind=huid|article|article2` streams from manakonline with server-side bearer (never exposes token); gallery in verify detail | image proxy endpoint | image viewer in detail modal |
| F10 | **Dispatch return verify** — hallmark return flow optionally verifies each returned HUID against BIS before accepting (warn-only, since fresh HUIDs may lag BIS sync); shows per-piece BIS check result | verify hook in return validate | return dialog check column |

## Safety rails
- BIS creds live in backend env only (defaults = public app creds from APK); never sent to frontend.
- All verify writes go to new collection `huid_verifications` + audit log; **no existing collection is mutated** except optional F7 badge fields on stock (deferred: read-only join instead).
- Rate discipline: per-HUID 24h cache, bulk cap 25, nightly cap 50, 300ms spacing.
- Deploy via `deploy.sh` on VPS (never `down -v`, one service at a time, scheduler lock cleared by script). Dry-run first.

## Implementation order
F1→F2 (service+endpoint, unit tests with mocked BIS) → F3/F4/F5 (ledger UI) → F6 (bulk+scheduler) → F8 (alerts) → F9 (images) → F7 (stock) → F10 (dispatch).
Test: pytest backend (mock httpx), live smoke vs BIS with 5C4BZ2 + invalid code, frontend build, then deploy + production smoke.