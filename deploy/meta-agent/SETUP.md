# Navrang Trade Meta-Agent — Setup

ONE external agent (Hermes, pi, or openclaw — the owner picks one) watches the
whole family trade stack 24x7 and messages the owner. It never trades. The
navrang backend is the only process that talks to Angel One; the agent only
reads a sanitized JSON feed and gives advice over Telegram or push.

Run exactly one meta-agent. Two agents watching the same feed just duplicate
alerts and burn tokens. Related docs: `deploy/hermes-trade/SETUP.md` (Hermes
details) and `deploy/gev/SETUP.md` (macro bridge details).

## Architecture

```mermaid
flowchart LR
  subgraph Broker side
    A1[SmartAPI account 1] --> M
    A2[SmartAPI account 2] --> M
    AN[... family accounts] --> M
    M[Backend monitor<br/>refresh + alert sweep<br/>every 30 min, 24x7]
  end
  M --> F["GET /api/angel-trade/agent-feed<br/>+ /macro-compare"]
  F --> AG[Meta-agent<br/>Hermes OR pi OR openclaw]
  AG --> TG[Telegram / push<br/>to owner]
  subgraph Macro side
    G[GEV MCP<br/>localhost:4173] --> B[Macro bridge<br/>angel_trade_macro.py]
    D[Direct feeds<br/>USGS + GDELT] --> B
  end
  B --> C[AI manager context<br/>advisory colour]
  C --> F
```

The backend does the heavy lifting (logins, snapshots, alert rules, briefs,
macro pull). The agent's job is judgement: read the feed, decide what is worth
a message, and stay silent otherwise.

## The agent contract (VERIFIED against backend code)

**Auth.** Cookie only: `Cookie: access_token=<JWT>`. There is no Bearer
fallback. A valid JWT alone is not enough — the backend also requires an
active `db.sessions` row keyed by the token hash. Mint both together on the
server (see `deploy/hermes-trade/SETUP.md` §1):

```bash
backend/.venv/bin/python deploy/hermes-trade/mint_token.py --username <admin-user> --days 30
```

Re-mint monthly. Revoke anytime with `mint_token.py --revoke <token>` or the
admin sessions UI. Prefer a dedicated admin user for the agent token.

**Main feed.** `GET https://api.nj.zexus.co/api/angel-trade/agent-feed`
returns `{context, alerts, briefs, capabilities}`. Context holds sanitized
portfolio snapshots, recent alerts and macro context; no secrets by
construction. `capabilities` tells the agent what else it may call:

```json
{
  "read_only": true,
  "can_place_orders": false,
  "refresh_endpoint": "/api/angel-one/refresh-all",
  "chat_endpoint": "/api/angel-trade/ai/chat",
  "macro_ingest_endpoint": "/api/angel-trade/macro-context",
  "macro_compare_endpoint": "/api/angel-trade/macro-compare"
}
```

**World vs holdings.** `GET /api/angel-trade/macro-compare` joins world
signals to actual commodity exposure. Implemented in
`backend/app/services/angel_trade_compare.py` (VERIFIED in code 2026-11-24;
UNVERIFIED whether the parallel work is deployed to production yet). Shape:

```json
{
  "macro": {"source": "direct-feeds", "signals": [{"symbol": "GOLD", "kind": "...", "headline": "...", "severity": "info"}]},
  "exposure": [{"symbol": "GOLDM", "kind": "commodity", "market_value": 0.0, "unrealised": 0.0, "accounts": ["label"], "positions": 1, "holdings": 0}],
  "links": [{"signal": {"symbol": "GOLD"}, "exposed": [{"symbol": "GOLDM", "market_value": 0.0, "accounts": ["label"]}], "covered": true}],
  "uncovered_symbols": ["CRUDEOIL"],
  "generated_at": "<IST ISO timestamp>"
}
```

`uncovered_symbols` = commodities the family holds with no fresh world
signal. Uses cached snapshots only, never calls the broker. GOLD signals
also cover SILVER variants; MCX roots are matched by symbol prefix.

## Quickstart: Hermes (most complete)

Everything is already written — follow `deploy/hermes-trade/SETUP.md`
end to end; do not duplicate it here. In short: mint token → fill
`deploy/hermes-trade/.env` → `docker compose -f
deploy/hermes-trade/docker-compose.hermes.yml up -d` → Telegram via
@BotFather → register the hourly-watch / morning-brief / closing-brief cron
jobs by messaging the bot. It ships SOUL.md, a healthcheck, and eight
vendored trading-discipline skills (advisory only, INR/MCX adapted).

## Quickstart: pi (or any CLI agent that can curl + loop)

Any agent works if it can send the cookie and run on a timer. Minimal
watch-loop — poll every 30 min, alert only on new alert ids:

```bash
#!/usr/bin/env bash
# navrang-watch.sh — TOKEN from mint_token.py; jq required.
BASE=https://api.nj.zexus.co
STATE=$HOME/.navrang-seen-alerts
touch "$STATE"
while true; do
  if feed=$(curl -fsS -H "Cookie: access_token=$TOKEN" \
      "$BASE/api/angel-trade/agent-feed"); then
    echo "$feed" | jq -r '.alerts[] | "\(._id)\t\(.title): \(.body)"' |
    while IFS=$'\t' read -r id msg; do
      grep -q "^$id$" "$STATE" && continue
      echo "$id" >> "$STATE"
      # Replace with your push channel (Telegram bot API, ntfy, pi tool):
      echo "[navrang] $msg"
      # e.g. curl -fsS -d "$msg" "https://api.telegram.org/bot$BOT/sendMessage" \
      #        -d chat_id="$CHAT_ID" -d text="$msg"
    done
  else
    echo "[navrang] feed unreachable or token expired — check/re-mint"
  fi
  sleep 1800
done
```

Alert ids (`_id`) are stable hex strings; the feed upserts per rule+subject,
so a re-fired alert replaces the old one. Run it under tmux/systemd/nohup.
Let your agent (pi or similar) read the same feed for richer judgement:
summaries via `capabilities.chat_endpoint`, world-vs-holdings via
`/macro-compare`. Keep the loop dumb; keep the judgement in the agent.

## Quickstart: openclaw (cron-style skill)

Generic recipe — openclaw config keys for this are UNVERIFIED; do not invent
them. The pattern that works with any cron-capable agent:

1. Give the agent one skill/instruction file: "Fetch
   `GET /api/angel-trade/agent-feed` with cookie `access_token=$TOKEN`.
   Compare `alerts[]._id` against a saved seen-list. Message the owner only
   for new alerts or stale data. Never call write endpoints."
2. Store the token in the agent's secret store or an env file it can read;
   never paste it into chat logs.
3. Schedule a job every 30 minutes (market hours plus a pre-open slot) and a
   morning/closing brief job on weekdays, using whatever scheduler your
   openclaw install documents.
4. Point delivery at the owner's Telegram/chat channel per openclaw's own
   messaging docs.

What is verified: the HTTP contract above works with plain curl, so any
scheduler that can run curl qualifies. What is unverified: openclaw-specific
skill syntax, cron config names, and channel setup on this machine.

## Safety rules (non-negotiable)

- **Never give the agent broker credentials.** No Angel One client code,
  PIN, TOTP secret, or SmartAPI key leaves the backend. The agent gets a
  navrang JWT only, and that JWT is revocable.
- **Advisory only.** No order placement is possible even with a stolen
  token: the SmartAPI service allowlist (`ALLOWED_ROUTES` in
  `backend/app/services/angel_one_service.py`) contains read routes only and
  rejects anything else (VERIFIED). `capabilities.can_place_orders` is
  `false`; agents must treat write endpoints beyond refresh/chat/macro as
  off-limits anyway.
- **LLM keys.** Owner decision 2026-11-24: the backend trade AI uses the
  Alibaba **token-plan** endpoint jcode uses
  (`https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1`,
  model `qwen3.7-plus`) via `TRADE_AI_BASE_URL` / `TRADE_AI_API_KEY` /
  `TRADE_AI_MODEL` in `backend/.env`; unset falls back to the shared ERP
  provider. ToS caveat: Token Plan keys are licensed for interactive
  coding tools; unattended 24x7 use carries suspension risk — the owner
  accepted this for the backend AI. For the external meta-agent's own
  cron, prefer a pay-as-you-go key
  (`https://dashscope-intl.aliyuncs.com/compatible-mode/v1`).
- The token is an admin session: dedicated admin user, monthly re-mint,
  revoke on any suspicion. Keep agent dashboards/APIs off or authenticated.

## Linking family accounts (owner does this, once per account)

In the portal: **/trade → Settings → Add account**, one account at a time.
Each needs: a label, the Angel One **client code**, the SmartAPI **api_key**,
the **4-digit PIN**, and the **TOTP secret** (from the SmartAPI authenticator
enrolment QR). The backend stores these and logs in server-side; the
meta-agent never sees them.

One-time SmartAPI app registration at <https://smartapi.angelbroking.com>:

| Field | Value |
|---|---|
| App Name | anything, e.g. `NavrangTrade` |
| Redirect URL | `https://nj.zexus.co/trade` (required field; unused by our server-side flow). The portal lives ONLY on nj.zexus.co — on the public jewellery site /trade redirects there |
| Primary Static IP | `140.245.215.236` — production VPS IPv4 (VERIFIED 2026-11-24) |

**One app key serves all family accounts.** Register the app once, then add
each account in Settings with the same api_key but its own client code,
PIN and TOTP secret. If the VPS IP ever changes, update the SmartAPI app's
static IP first or all logins will fail.
