# Hosting /trade on the web — deploy plan

**DEPLOYED 2026-11-24 09:09 UTC (VERIFIED).** Production VPS `~/navrang`
fast-forwarded `b0ad6b5e → d115e9ea` via git bundle over SSH (GitHub auth
was expired on both machines; refresh it when convenient —
`gh auth login` locally + fresh PAT in VPS `~/.git-credentials`).
VPS "dirty" zb_* edits were byte-identical to incoming commits (backups
in VPS `/tmp/zb-dirty-20261124-090405.patch`), so nothing was lost.
Backend/frontend images rebuilt; `up -d` only (no down, no volume ops).
Verified after: `/health` 200, `nj.zexus.co/trade` 200 serving the new
bundle (World tab strings present in lazy chunk), `macro-compare` 401
unauthenticated (admin-only as designed), scheduler registered
angel_one_refresh / angel_trade_watch / angel_trade_brief jobs,
TRADE_AI_* env present in backend + scheduler containers, zero
tracebacks in backend logs. MongoDB/Redis untouched (Up 4 weeks).
No angel_* collections existed before deploy; none migrated.

**Owner decision 2026-11-24: the whole trade stack lives ONLY on
`https://nj.zexus.co` (private ERP domain), NOT on the public jewellery
site.** Nginx already routes nj.zexus.co → the same frontend (3000) and
backend (8000), so no server config change was needed. The frontend
`/trade` route hard-redirects public-site hosts to nj.zexus.co
(`TradePortalGate` in App.js). Note: the public site is a separate Astro
app, so `navrangjewellers.co.in/trade` is simply 404 there — the
family portal is not reachable from the public domain at all.

## Blockers (historical, resolved by bundle deploy)

1. **GitHub auth expired on BOTH machines.** `git ls-remote origin`
   fails locally ("Repository not found" — token can't see
   `vraj1512/navrang`) and on the VPS ("Invalid username or token").
   Owner must refresh credentials (e.g. `gh auth login` locally, and a
   fresh PAT in the VPS `~/.git-credentials`). Do NOT deploy around this
   silently.
2. **VPS checkout is dirty** (`zb_catalog.py`, `zb_client.py` modified —
   another workstream). A plain `git pull` may conflict; coordinate with
   whoever owns those edits. Never stash in shared checkouts.
3. Owner go-ahead for the production deploy itself (root rule: deploys
   only when explicitly asked).

## Deploy steps (reference for future releases)

```bash
# on the VPS (ssh ubuntu@100.91.16.60, key ~/Downloads/ssh-key-2026-03-22.key)
cd ~/navrang
git fetch origin && git log --oneline HEAD..origin/main | head   # review first
git pull --ff-only origin main          # resolve zb_* edits with their owner
docker compose build backend frontend scheduler
docker compose up -d backend frontend scheduler   # NEVER `down -v`
```

No DB migration needed: trade collections are created lazily. No writes
to existing ERP data. Rollback = `git checkout b0ad6b5e && docker compose
up -d --build backend frontend scheduler`.

## After deploy

1. `https://nj.zexus.co/trade` loads (admin login required); the public
   site's `/trade` redirects there.
2. Owner creates the SmartAPI app (see `deploy/LINK_ACCOUNTS.md` —
   Primary Static IP `140.245.215.236` matches this VPS).
3. Add accounts one by one in Settings; watch cycle starts automatically
   (30-min scheduler), macro bridge works via keyless direct feeds —
   GEV Node app optional, and inside Docker use the direct tier only
   (see `deploy/gev/SETUP.md`).
4. Optional: meta-agent container per `deploy/meta-agent/SETUP.md`.
5. Backend trade AI (owner decision): uses the Alibaba token-plan
   endpoint jcode uses. Set in the VPS root `.env`:
   `TRADE_AI_BASE_URL=https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1`,
   `TRADE_AI_API_KEY=<token-plan key>`, `TRADE_AI_MODEL=qwen3.7-plus`.
   Live-verified 2026-11-24 (models list + qwen3.7-plus chat completion).
   Unset = falls back to the ERP's shared AI provider.
## trade.zexus.co — dedicated trade domain (owner decision 2026-11-24)

Status: **DEPLOYED 2026-11-24 11:31 UTC (VERIFIED).** Owner added the DNS
record (A trade → 140.245.215.236); installer ran clean on the VPS.
Verified live: LE cert CN=trade.zexus.co (expires 2027-02-22), /trade 200
serving main.13c5f963.js (redesign + History tab), CORS preflight from
https://trade.zexus.co accepted by api.nj.zexus.co, /api/angel-trade/history
401 unauthenticated, nj.zexus.co alias still 200, backend logs zero
tracebacks. History recording proven with a real refresh: 3 account points
in angel_trade_history (Vraj/Vivek/Krish), AI digest returns today's roll-up.
MongoDB/Redis untouched; `up -d` only, never down, no volume ops.

Re-run / future installs on the VPS:

```bash
cd ~/navrang && sudo bash deploy/trade/install-trade-domain.sh
```

The installer: bootstraps a port-80 ACME vhost → certbot HTTP-01 cert →
installs the full vhost (`deploy/trade/trade.zexus.co.nginx.conf`, same
frontend 3000 / backend 8000 as nj) → appends `https://trade.zexus.co` to
`CORS_ORIGINS` in `.env` (backup kept) → `docker compose up -d backend
scheduler` (never down, never volume ops) → curls health.

What already works without any server change:
- `COOKIE_DOMAIN=.zexus.co` — one login covers nj + trade.
- Frontend `TRADE_PORTAL_ORIGIN` points at trade.zexus.co; nj stays an alias
  (`TRADE_PORTAL_ALIAS_ORIGINS`). Public-site `/trade` redirect follows.
- `/login?next=https://trade.zexus.co/trade` bounce is implemented and
  allowlisted to our own https hosts (`utils/loginRedirect.js`, tested).
- Passkeys: RP ID stays `nj.zexus.co` (WebAuthn forbids sibling domains), so
  the trade domain is password-only; the UI hides device-lock there
  (`isWebAuthnRpHost`). To get passkeys ON trade.zexus.co later, the RP ID
  would have to move to `zexus.co` and every device re-enroll — deliberately
  NOT done silently.
- GEV front door (8443) still on nj.zexus.co: `GEV_TRADE_PUBLIC_ORIGIN` is
  single-origin, so moving it is a separate GEV-repo change.

Cert reminder: nj.zexus.co cert expires **2026-12-18**; certbot auto-renews.
