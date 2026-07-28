# Cashfree Go-Live Safety Runbook

Date prepared: July 28, 2026

Cashfree is an NJ-only payment collection subsystem. It is disabled by default and must not be enabled in production until every item in this runbook is complete.

## Non-Negotiable Release Rule

Never hand over gold because of:

- A customer success screen.
- A browser redirect.
- A QR code result.
- A webhook by itself.
- Cashfree order status `PAID` by itself.

The default release policy is `settled`. The ERP can post a Cashfree payment to an invoice only after all of these checks pass:

1. Cashfree Get Order reports the stored order as `PAID`.
2. Get Payments returns exactly one `SUCCESS` payment.
3. Order ID, payment ID, INR currency and amount match the stored request.
4. The payment group is in `CASHFREE_POSTABLE_PAYMENT_GROUPS`.
5. Get Settlements by Order ID reports settlement status `SUCCESS` with a bank settlement UTR.
6. An admin checks the Cashfree Dashboard, types the full invoice number and posts the payment.

Until step 6 succeeds, the invoice balance stays unchanged and the UI must show that owner/admin posting is pending.

## Default Production Policy

```text
CASHFREE_ENABLED=false
CASHFREE_UI_ENABLED=false
CASHFREE_ENV=sandbox
CASHFREE_PAYMENT_POSTING_ENABLED=false
CASHFREE_REFUNDS_ENABLED=false
CASHFREE_RELEASE_POLICY=settled
CASHFREE_PAYMENT_METHODS=upi,nb,banktransfer
CASHFREE_POSTABLE_PAYMENT_GROUPS=upi,net_banking,bank_transfer
```

Cards, prepaid cards and wallets may be activated on the Cashfree merchant account, but they are not approved for gold release under the default ERP policy. Changing that policy requires a written owner-approved chargeback and fraud SOP.

Cashfree can classify RuPay credit-card-on-UPI, UPI credit line and prepaid UPI instruments under the broader UPI family. The ERP rejects credit, PPI and prepaid UPI instruments even when `payment_group` is `upi`. Disable those instruments in Cashfree for the production gold flow so customers do not complete a payment that staff cannot release against.

## Anniversary Campaign Tracker

Cashfree's published anniversary terms, checked on July 28, 2026, state that the campaign runs from June 12, 2026 through August 31, 2026, provides zero transaction fee on up to ₹20 lakh of GTV per month, and requires UPI to remain at least 40% of monthly GTV.

Cashfree's RM separately stated that this new account will be reviewed when campaign GTV reaches ₹5 lakh and that a 60% credit-card share can nullify the free-MDR benefit. The ₹5 lakh checkpoint is account-specific and is not written on the public terms page, so retain written confirmation from Cashfree before relying on the benefit.

The owner-only ERP tracker shows:

- Verified monthly Cashfree GTV and transaction count.
- Progress to the account-specific ₹5 lakh review checkpoint.
- Progress to the published ₹20 lakh monthly free-MDR GTV cap.
- UPI, card and total non-UPI shares.
- A published-rule warning when UPI is below 40%.
- A separate RM warning when the ₹5 lakh checkpoint is reached and card share is at least 60%.

The tracker is an operational estimate from Cashfree payments verified by this ERP. Cashfree Dashboard totals and written Cashfree confirmation control final campaign eligibility.

Official terms: https://www.cashfree.com/payment-gateway-charges/#cf-10yr-anniversary-tnc

## Approved Domain Dependency

Cashfree approved `navrangjewellers.co.in`, not `nj.zexus.co`.

As verified on July 28, 2026, `https://navrangjewellers.co.in/pay/test-token` returns HTTP 404 and the approved domain is serving a separate public website build. Do not enable Cashfree until that website deploys the `/pay/{token}` page and its Content Security Policy permits Cashfree SDK, API and frame origins.

## Sandbox Acceptance Cases

- Correct UPI success stages the payment without changing invoice balance.
- Correct net-banking success stages the payment without changing invoice balance.
- Failed and user-dropped attempts do not change the invoice.
- Duplicate webhooks are idempotent.
- Wrong amount, wrong currency or wrong order ID is rejected.
- Multiple successful payments force owner review.
- A card or wallet payment cannot be posted under the bank-rail policy.
- Invoice financial edits are blocked while payment is active or awaiting posting.
- Settlement pending or missing UTR blocks posting.
- Settlement `SUCCESS` plus UTR permits one admin posting only.
- Repeated posting is idempotent and does not duplicate the payment row.
- Refunds remain disabled in ERP; any live refund uses Cashfree Dashboard with owner approval.

## Enabling Sequence

1. Deploy and verify the approved-domain payment route.
2. Configure sandbox credentials and webhook URL. Keep `CASHFREE_UI_ENABLED=false` until the approved route is live; backend sandbox testing can use `CASHFREE_ENABLED=true` independently.
3. Keep invoice posting and refunds disabled.
4. Complete every sandbox acceptance case and retain screenshots/API references.
5. Switch to production credentials while keeping posting disabled.
6. Run a low-value real transaction and confirm settlement UTR.
7. Enable `CASHFREE_PAYMENT_POSTING_ENABLED` and `CASHFREE_UI_ENABLED` only after owner sign-off.
8. Keep ERP refunds disabled until return, accounting and approval workflows are separately tested.
