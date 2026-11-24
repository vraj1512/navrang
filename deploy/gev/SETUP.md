# God's Eye View (GEV) macro bridge — Setup

Optional, **works without GEV too**. The trade portal's watch cycle (every
30 min, 24x7) now pulls macro world signals automatically via
`backend/app/services/angel_trade_macro.py`:

- **COPPER**: USGS earthquakes M5.5+ in the Chile/Peru mining belt.
- **CRUDEOIL**: Gulf conflict news coverage (GDELT DOC 2.0, English, 24h)
  and — with GEV running — live AIS tanker counts in the Strait of Hormuz.
- **GOLD/SILVER**: elevated-conflict safe-haven colour when GDELT escalates.

Two source tiers, tried in order each cycle:

1. **GEV MCP** at `GEV_MCP_URL` (default `http://localhost:4173/mcp`):
   richer signals (AIS vessels need GEV; AISStream requires a key).
2. **Direct public feeds** (keyless USGS + GDELT DOC article API):
   automatic fallback so the bridge never goes dark. No setup needed for
   this tier. GDELT rate-limits to ~1 request/5s; the 30-min cycle is far
   below that, and a 429 just skips that feed for the cycle.

Stored via the same `angel_trade_macro` collection as the admin
`POST /api/angel-trade/macro-context` endpoint; 6-hour freshness TTL; the
AI manager treats it as advisory colour only. No orders, ever.

## Run GEV on the backend host (optional tier 1)

GEV is a Node app, **not Docker** (upstream ships no image). Node 24.14+.

```bash
# on the production VPS, as the deploy user
git clone https://github.com/bilawalsidhu/gods-eye-view.git ~/gods-eye-view
cd ~/gods-eye-view
npm install
npm run build:panel     # required once; rebuild after updating GEV
npm run dev             # serves http://localhost:4173 incl. /mcp
```

Keep it running (pick one):

```bash
# tmux (simplest)
tmux new -d -s gev 'cd ~/gods-eye-view && npm run dev'

# or a systemd user unit (~/.config/systemd/user/gev.service)
#   [Unit]
#   Description=Gods Eye View (macro feeds for Navrang Trade)
#   [Service]
#   WorkingDirectory=%h/gods-eye-view
#   ExecStart=/usr/bin/npm run dev
#   Restart=always
#   [Install]
#   WantedBy=default.target
# then: systemctl --user enable --now gev
```

### Security posture

- **Loopback only.** GEV's `/mcp` route accepts only same-machine loopback
  requests and refuses proxied ones (upstream design). Do **not** expose
  port 4173 through nginx/Cloudflare. The backend calls it host-locally.
- Backend container caveat: if the backend runs in Docker, `localhost`
  inside the container is not the host. Either run the backend with
  `network_mode: host` (not our default), or set `GEV_MCP_URL` to the
  host gateway, e.g. `http://172.17.0.1:4173/mcp` — but GEV will refuse
  non-loopback clients, so for the containerised backend the supported
  path is the **direct-feeds tier** (works out of the box) or run GEV
  inside the same network namespace. Simplest working setup on our VPS:
  direct feeds; GEV on a workstation for visual analysis.
- Optional AIS key: GEV Provider Settings → AISStream key enables live
  vessel feeds. Without it `vessels_in_area` may return nothing and the
  bridge keeps the GDELT crude signal.

### Configure the backend

```bash
# backend/.env (only if GEV runs somewhere other than the default)
GEV_MCP_URL=http://localhost:4173/mcp
```

No other config. The bridge is always on inside `angel_trade_watch_cycle`
and never raises into the scheduler; each feed fails independently.

## Verify

```bash
# GEV MCP alive (on the host running GEV)
curl -fsS http://localhost:4173/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | head -c 200

# after a watch cycle, macro doc present (mongo shell)
#   db.angel_trade_macro.findOne({_id:"latest"})
# or as admin in the portal: the AI manager context includes macro_context,
# and GET /api/angel-trade/agent-feed shows it under context.
```

Watch-cycle result now carries `macro: {source, signals, saved}` where
`source` is `gev` or `direct-feeds` — check scheduler logs
(`[AngelMacro]` lines) to see which tier is active.