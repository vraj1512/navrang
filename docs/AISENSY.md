# AiSensy — setup and meeting checklist

Status: plan bought (Growth Suite, ₹1,425 + GST monthly). Backend code is ready and
switched off. Nothing sends until `AISENSY_ENABLED=true`.

## What is already built

- `backend/app/services/aisensy_service.py` — posts to
  `https://backend.aisensy.com/campaign/t1/api/v2` with the documented fields:
  `apiKey, campaignName, destination, userName, source, templateParams, tags, attributes`.
- Sends one **utility** template with exactly 3 parameters, in this order:
  `[payment link, invoice number, amount]`.
- `POST /api/cashfree/.../whatsapp` sends the payment link; the Cashfree sheet and
  split-collection modal hide "Send on WhatsApp" when `whatsapp_enabled` is false.
- Payment reminders: the "Send Now" button on `/payment-reminders` uses the AiSensy
  reminder campaign when `AISENSY_REMINDER_CAMPAIGN` is set, otherwise the legacy
  provider. Customers are read from `contact` (old code read `phone` and always 400ed).
  A 503 now shows "WhatsApp is not switched on yet" instead of a generic error.
- `backend/scripts/aisensy_smoke.py` sends one real message (see below).
- Tests: `backend/tests/test_aisensy_service.py` (payload, phone rules, failures).

## Ask AiSensy tomorrow (get answers in writing)

1. Is ₹1,425/month locked after month one, or does it revert to ₹1,500?
2. Are the ₹550 WhatsApp credits included on this plan, and do they expire?
3. Your rate card says ₹1.09 marketing / ₹0.145 utility. Meta India is ₹0.8631 /
   ₹0.115. Confirm credits are Meta + 18% GST with no margin, or show the split.
4. Confirm the API campaign supports 3 template variables and a document (PDF) header.
5. Delivery/read status: is there an API or webhook, or dashboard only?
6. Marketing opt-in rules for imported contacts — what gets the number restricted?
7. Blue tick: who files it, what documents, how long?
8. Refund/cancellation terms in writing (their Shopify reviews show refund friction).

## Onboarding order

1. Register 9429420243 on the API. It must never be used in the WhatsApp app again.
2. Meta business verification with GST certificate + shop name.
3. Create utility template (exactly 3 variables):
   `Navrang Jewellers: Pay {{2}} for invoice {{3}} securely here: {{1}}`
4. Campaigns → +Launch → API Campaign → attach template → set **Live** → copy name.
5. Developer → API Campaign key → generate → copy key.
6. Reminder template (utility), exactly 3 variables: [name, amount, due date].
   Create the API campaign and set `AISENSY_REMINDER_CAMPAIGN` to its name.
7. Marketing templates: festival greeting, monthly offer, sale PDF (document header).
8. Import contacts: Navrang export (313 customers, 261 usable phones) + your list,
   dedupe by phone. Tag by source/city.

## Switch on (server)

Append to the **repo-root** `~/navrang/.env` on the VPS (this is the file
`docker-compose.yml` reads via `env_file: .env`; `backend/.env` is only an example):

```
AISENSY_ENABLED=true
AISENSY_API_KEY=<key>
AISENSY_PAYMENT_LINK_CAMPAIGN=<exact campaign name>
AISENSY_SENDER_NAME=Navrang Jewellers
AISENSY_REMINDER_CAMPAIGN=<reminder campaign name, optional>
```

The campaign name must match the live API campaign exactly.

Then force a real recreate, because the container only reads these at import:

```
docker compose up -d --force-recreate backend
docker compose exec backend printenv AISENSY_ENABLED
```

`bash deploy.sh` rebuilds the image; `--force-recreate` guarantees the new env is read.
`CASHFREE_UI_ENABLED=true` is already set live; without it the whole Cashfree panel,
including the WhatsApp button, is hidden.

Smoke test, before touching the UI:

```
ssh ... 'cd ~/navrang && docker compose exec backend python scripts/aisensy_smoke.py 9429420243'
```

Expect `OK: {'sent': True, ...}` and one WhatsApp message on your phone.
For `template params mismatch`, the template does not have exactly 3 variables.

## Broadcast plan (1,000 contacts)

- Warm the number first: 20–30 known customers, ask them to reply.
- Then 250 at a time, watch delivery and quality rating between batches.
- Never send marketing to a list that never opted in — that is what restricts a
  new number. Festival greetings are safer than "50% off" blasts.
- Links only inside approved templates, no URL shorteners.

## Not built (on purpose)

- Webhook endpoint. AiSensy's webhook page is JS-only and its contract is not
  readable; delivery status is visible in their dashboard. Add a webhook only if
  the meeting confirms a signed payload and a real need.
- In-app broadcast builder. Campaigns run from the AiSensy dashboard.

## 30 WhatsApp scenarios (status today)

Wired = code sends it once the campaign env var is set. Template needed = the app has the data and trigger, only an approved template + campaign is missing.

| # | Scenario | Trigger in ERP | Status |
|---|---|---|---|
| 1 | Payment link | Cashfree sheet / split collection | wired |
| 2 | Payment reminder | Reminders → Send Now | wired (needs kind=utility) |
| 3 | Order confirmed | order create | wired via `AISENSY_ORDER_CAMPAIGN` |
| 4 | Order payment received | record payment | wired, same campaign |
| 5 | Order ready for pickup | status change | wired, same campaign |
| 6 | Order delivered | delivery confirm | wired, same campaign |
| 7 | Festival greeting | dashboard broadcast | dashboard |
| 8 | Monthly offer | dashboard broadcast | dashboard |
| 9 | Sale PDF | dashboard document campaign | dashboard |
| 10 | New arrival announcement | dashboard | dashboard |
| 11 | Gold-rate alert | gold rates page (not built) | template needed |
| 12 | Invoice copy (PDF) | invoice card | needs public signed PDF |
| 13 | Estimate/quotation follow-up | GST queue | template needed |
| 14 | Estimate expiring | scheduler | template needed |
| 15 | Advance receipt | advance screen | template needed |
| 16 | Debit/udhaar reminder | customer debits | template needed |
| 17 | Installment due | scheduler | template needed |
| 18 | Installment paid | payment | template needed |
| 19 | Hallmark ready | hallmark dispatch | template needed |
| 20 | Repair ready | orders/karigar | template needed |
| 21 | Challan dispatched | challan | template needed |
| 22 | Delivery out for dispatch | delivery | template needed |
| 23 | Supplier payment advice | settlement | template needed |
| 24 | Supplier return settled | supplier returns | template needed |
| 25 | Birthday wish | customer DOB | needs DOB data |
| 26 | Anniversary wish | customer DOB | needs data |
| 27 | Win-back inactive customer | analytics | template needed |
| 28 | Feedback / review request | after delivery | template needed |
| 29 | Referral ask | after delivery | template needed |
| 30 | KYC/document request | customer profile | template needed |

Why 3 campaigns cover 21 rows: one order template carries `[name, order number, status]`, so any order event reuses it. Add a campaign only when the message needs different variables.

## API keys: server only

Never put the AiSensy key in the frontend. Anything shipped to the browser is public.
The ERP reads it from the server `.env`; Settings shows a Connected/Not configured
card with campaign names (no key). A key-entry form would store a shop-wide secret in
the database for one user's convenience — not worth the attack surface.
