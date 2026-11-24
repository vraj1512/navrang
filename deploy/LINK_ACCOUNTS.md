# Linking your Angel One accounts — one by one

For the owner. Do this once per family account, in order. Everything is
entered in the ERP/trade portal UI; nothing goes into chat or files.

## Step 0 — Create ONE SmartAPI app (once, covers all accounts)

At <https://smartapi.angelbroking.com> → your profile → **Create an App**:

| Field | What to enter | Why |
| --- | --- | --- |
| App Name | `NavrangTrade` (any name) | Just a label |
| Redirect URL | `https://nj.zexus.co/trade` | Required field; our server-side TOTP login never uses OAuth redirect, but it must be a valid HTTPS URL. The portal lives ONLY on nj.zexus.co, never the public jewellery site |
| Post back URL | leave empty | Optional, unused |
| Primary Static IP | `140.245.215.236` | Your production VPS public IPv4 (VERIFIED 2026-11-24). SmartAPI checks the IP that API calls come from — the backend runs on the VPS |
| Secondary Static IP | leave empty, or your home/office IPv4 if you'll also run from there | Optional |

After creating, copy the **API Key** shown for the app. One key works for
every family account (each login uses that account's own client code + PIN
+ TOTP).

> If you test from your Mac instead of the VPS, add that machine's public
> IPv4 as Secondary — otherwise logins will fail with an IP mismatch.
> Home broadband IPs change; the VPS IP is the stable one.

## Step 1 — Per account, collect 3 things

For EACH family member's Angel One account:

1. **Client code** (e.g. `V12345`) — top-left of the Angel One app profile.
2. **4-digit trading PIN** — the one used to log in.
3. **TOTP secret** — Angel One app → Profile → **Enable TOTP** shows a QR
   and a text key ("can't scan? copy key"). Copy the TEXT key (not the
   6-digit rotating code). Our backend generates the rotating codes itself.

## Step 2 — Add in the portal

`https://nj.zexus.co/trade` → **Settings** tab → **Add account**:
label (e.g. "Papa MCX"), client code, API key (same one from Step 0), PIN,
TOTP secret → Save. Then hit **Refresh** — a green login pill means live.

Repeat Step 1–2 for the next account. Accounts appear side-by-side in
Overview, and the AI manager + World tab automatically include every
enabled account.

## Safety (already enforced, nothing to configure)

- PIN / TOTP / API key are Fernet-encrypted at rest; never shown again,
  never sent to the AI or to external agents.
- The SmartAPI layer is a read-only allowlist: funds, holdings, positions,
  orders, login. **No order endpoint exists in the code** — nothing can
  place, modify or cancel a trade.
- External agents (Hermes/pi/openclaw) only ever get a navrang JWT, never
  broker credentials. See `deploy/meta-agent/SETUP.md`.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Login fails "Invalid PIN" | PIN typed wrong, or account uses MPIN — use the 4-digit trading PIN |
| Login fails TOTP error | You pasted the 6-digit code, not the secret key. Re-enable TOTP and copy the text key |
| "Access denied / IP" | Calling IP not in the app's Static IP list. Add it or run from the VPS |
| Snapshot stale | Account disabled or login expired — Settings → toggle enabled, Refresh |