# Hermes Trade Monitor — Setup

Optional, **disabled by default**. Nothing here is wired into the root
`docker-compose.yml`; the monitor only runs when you explicitly start it.
Hermes is advisory-only and read-only: it gets a navrang JWT, never Angel One
credentials. Image: `nousresearch/hermes-agent` (verified from the upstream
README + docs/user-guide/docker; state lives in `/opt/data`).

## 1. Mint the admin token (on the server)

**JWT expiry finding:** backend tokens expire after
`Config.ACCESS_TOKEN_EXPIRE_MINUTES` = **480 minutes (8 h)** by default
(`backend/app/config/__init__.py:87`, env-overridable). "Remember me" is also
8 h. `create_access_token()` (`backend/app/utils/security.py:177`) accepts an
`expires_delta`, so a long-lived token is possible — but a valid JWT alone is
not enough: `validate_authenticated_token` (`backend/app/dependencies.py`)
requires an **active `db.sessions` record** keyed by SHA-256 of the full
token, and auth is **cookie-only** (`access_token` cookie; no Bearer
fallback). Therefore `mint_token.py` both mints a 30-day token (reusing the
backend's own `create_access_token`) and inserts the matching session:

```bash
# from repo root, with backend/.env present (JWT_SECRET_KEY, MONGO_URL, DB_NAME)
backend/.venv/bin/python deploy/hermes-trade/mint_token.py --username <admin-user> --days 30
```

Paste the printed token into `.env` as `NAVRANG_ADMIN_TOKEN`. Re-mint monthly
(a calendar reminder helps). Revoke anytime:
`mint_token.py --revoke <token>` or via the admin sessions UI.

Test it (cookie is what the backend actually reads):

```bash
curl -fsS -H "Cookie: access_token=$TOKEN" \
  https://api.nj.zexus.co/api/angel-trade/agent-feed | head -c 300
```

## 2. Configure

```bash
cd deploy/hermes-trade
cp .env.example .env                 # fill token, LLM key, Telegram values
mkdir -p data
cp config/config.yaml data/config.yaml
cp config/SOUL.md     data/SOUL.md
```

**Provider key:** `config/config.yaml` uses Hermes' `provider: "custom"`
(any OpenAI-compatible endpoint), defaulted to Alibaba Model Studio
international PAYG (`https://dashscope-intl.aliyuncs.com/compatible-mode/v1`,
model `qwen-plus`). Put the key in `.env` as `NAVRANG_LLM_API_KEY`.

> **ToS caveat:** Coding Plan / Token Plan subscription keys are licensed for
> **interactive coding tools only**. Unattended cron automation must use a
> **pay-as-you-go** API key, or you risk suspension. PAYG qwen-plus is cheap
> for hourly feed checks. OpenRouter or Nous Portal work too — just change
> `base_url` + `default` in `data/config.yaml`.

## 3. Start

```bash
HERMES_UID=$(id -u) HERMES_GID=$(id -g) \
  docker compose -f docker-compose.hermes.yml up -d
docker logs -f hermes-trade
```

512 MB memory cap, non-root (s6 remaps to `HERMES_UID/GID`), restart
unless-stopped, healthcheck = `healthcheck.sh` against agent-feed. If it
OOMs during model turns, raise `mem_limit` to `1g`.

## 4. Telegram (recommended) / WhatsApp

1. Create a bot with **@BotFather**, put the token in `.env`
   (`TELEGRAM_BOT_TOKEN`). Get your numeric user id from **@userinfobot**;
   set `TELEGRAM_ALLOWED_USERS` (allowlist — anyone else is ignored) and
   `TELEGRAM_HOME_CHANNEL` (where cron briefs land). Restart the container.
2. Message the bot once; it should reply. Full guide:
   <https://hermes-agent.nousresearch.com/docs/user-guide/messaging>
3. WhatsApp uses a linked-device bridge (QR pairing) — see the same docs,
   WhatsApp section; it needs `hermes gateway setup` interactively:
   `docker exec -it hermes-trade hermes gateway setup`. Telegram alone is
   enough to start.

## 5. Register the cron jobs (natural language, inside Hermes)

Hermes has a built-in cron scheduler
(<https://hermes-agent.nousresearch.com/docs/user-guide/features/cron>).
Timezone is already `Asia/Kolkata` in the config. Just message the bot:

> Create three cron jobs. Create them here in this Telegram chat so results
> are delivered back to me ("origin"):
> 1. "hourly-watch": cron `0 9-23 * * *` — pull the navrang agent-feed per
>    SOUL.md; message me ONLY if something is actionable or data is stale;
>    otherwise stay silent.
> 2. "morning-brief": cron `55 8 * * 1-5` — send the pre-open morning brief.
> 3. "closing-brief": cron `55 16 * * 1-5` — send the closing day brief.

For the 23:30 slot, ask it to also add `30 23 * * *` to hourly-watch (Hermes
accepts one cron expression per job, so either a second job "late-watch" or
accept 23:00 as the last hourly check).

Or from the CLI (deliver defaults to local files; add the Telegram target
explicitly — see the delivery options table in the cron docs):

```bash
docker exec hermes-trade hermes cron create "55 8 * * 1-5" \
  "Send the morning brief per SOUL.md from the navrang agent-feed." \
  --name morning-brief
docker exec hermes-trade hermes cron list
docker exec hermes-trade hermes cron status
```

Jobs persist in `data/cron/jobs.json`. `hermes cron doctor` inside the
container reports misconfigurations without spending tokens.

## Safety recap

- Hermes never sees Angel One credentials; the navrang backend is the only
  broker-facing process, and agent-feed is sanitized + read-only
  (`capabilities.can_place_orders: false`).
- SOUL.md forbids order placement and write endpoints; the token is an
  ordinary revocable admin session — prefer a dedicated admin user for it.
- Keep the dashboard/API server off (default here). If you enable them,
  never expose them unauthenticated (see upstream docker docs).