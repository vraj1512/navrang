# Hosting /trade on the web — deploy plan

Status 2026-11-24 (VERIFIED): production VPS `~/navrang` is at `b0ad6b5e`
and does NOT contain the trade portal (v2.13.0), GEV bridge (v2.14.0) or
World tab (v2.15.0). Local main is 34 commits ahead.

**Owner decision 2026-11-24: the whole trade stack lives ONLY on
`https://nj.zexus.co` (private ERP domain), NOT on the public jewellery
site.** Nginx already routes nj.zexus.co → the same frontend (3000) and
backend (8000), so no server config change is needed. The frontend
`/trade` route hard-redirects public-site hosts to nj.zexus.co
(`TradePortalGate` in App.js).

## Blockers before deploy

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

## Deploy steps (once unblocked, ~10 min, no data risk)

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