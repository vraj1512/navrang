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

## 6. Vendored discipline skills

`skills/` holds eight **unmodified** skills from
[tradermonty/claude-trading-skills](https://github.com/tradermonty/claude-trading-skills)
(MIT, pinned commit `4080042a`, integrity-verified; see
`skills/ATTRIBUTION.md`): position-sizer, futures-position-sizer,
drawdown-circuit-breaker, pre-trade-discipline-gate, trader-memory-core,
signal-postmortem, trade-performance-coach, weekly-performance-digest.

Wiring (already committed, nothing to copy):

- Compose mounts `./skills` read-only at **`/opt/hermes-trade/skills`**.
- `config/config.yaml` sets `skills.external_dirs: [/opt/hermes-trade/skills]`
  — Hermes' documented mechanism for external skill folders
  (<https://hermes-agent.nousresearch.com/docs/user-guide/features/skills>,
  "External Skill Directories"). They show up in `skills_list`, `skill_view`
  and as `/skill-name` slash commands. The profile-local dir
  (`/opt/data/skills`) stays the place for agent-created skills; the
  read-only mount keeps vendored files pristine (external dirs are not a
  write-protection boundary by themselves).
- If you created `data/config.yaml` before this change, re-copy the
  template or add the `skills.external_dirs` block by hand.

Runtime dependencies (one-time; a venv under `/opt/data` survives container
recreation):

```bash
docker exec hermes-trade python3 -m venv /opt/data/skills-venv
docker exec hermes-trade /opt/data/skills-venv/bin/pip install \
  pyyaml jsonschema requests pandas-market-calendars
```

Run skill scripts with `/opt/data/skills-venv/bin/python` (SOUL.md tells
the agent this). `pyyaml` + `jsonschema` cover the journal/gate/coach/
digest; `requests` is only needed by signal-postmortem's optional FMP
auto-lookup (not used here); `pandas-market-calendars` is only needed by
drawdown-circuit-breaker's release-date math (empty/allowed states work
without it). position-sizer and futures-position-sizer are stdlib-only.
No FMP/Alpaca/Finviz keys are needed for any path used here.

Verify from inside the container:

```bash
docker exec hermes-trade hermes skills list   # vendored skills should appear
```

### India adaptation (MCX + NSE, INR)

These skills were written for US markets. They are used here as
**advisory reasoning discipline only — never order execution** (SOUL.md
hard rule 1 still governs). Adaptations, applied at invocation time so the
vendored files stay unmodified:

- **INR, not USD.** Account sizes, risk budgets and P&L are rupees. The
  calculators are currency-agnostic arithmetic; their "$" output labels
  mean ₹ in our usage. The agent must present ₹.
- **MCX lot sizes.** futures-position-sizer's built-in contract table is
  CME/USD only. For MCX (GOLD, GOLDM, SILVER, CRUDEOIL, NATURALGAS, ...)
  pass the verified lot size via `--multiplier`, the tick via
  `--tick-size`, plus `--contract-currency INR --fx-rate 1`. Example
  (GOLDM, lot 10 g, tick ₹1, ₹10 lakh account, 1% risk):

  ```bash
  /opt/data/skills-venv/bin/python \
    /opt/hermes-trade/skills/futures-position-sizer/scripts/futures_position_sizer.py \
    --symbol GOLDM --direction LONG --entry 72000 --stop 71500 \
    --account-size 1000000 --risk-pct 1 \
    --multiplier 10 --tick-size 1 --contract-currency INR --fx-rate 1
  ```

  Never guess a lot size — MCX revises them; take the current spec from
  the feed or the owner.
- **Drawdown monitoring is already server-side.** The navrang backend's
  alert rules (delivered in agent-feed `alerts`) are the authoritative
  drawdown monitor. drawdown-circuit-breaker is a second advisory opinion
  over the local journal only; its day/week/month boundaries and release
  dates use America/New_York (XNYS calendar), so treat its timing as
  approximate in IST and defer to the server alerts.
- **No US data fetches.** signal-postmortem is used in manual/offline
  recording mode; trader-memory-core's optional FMP MAE/MFE fetch is not
  used. Do not configure FMP/Alpaca/Finviz keys in this container.
- **Journal state** lives in `/opt/data/state/theses` (persistent via the
  `./data` mount), not inside the read-only skills mount.

## Safety recap

- Hermes never sees Angel One credentials; the navrang backend is the only
  broker-facing process, and agent-feed is sanitized + read-only
  (`capabilities.can_place_orders: false`).
- SOUL.md forbids order placement and write endpoints; the token is an
  ordinary revocable admin session — prefer a dedicated admin user for it.
- Keep the dashboard/API server off (default here). If you enable them,
  never expose them unauthenticated (see upstream docker docs).