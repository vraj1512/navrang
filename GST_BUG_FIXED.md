# ✅ GST Bug Fixed — Invoice 0090 Can Now Be Corrected

## Problem
Invoice `NJ/1/INV/0090` charged **IGST** to a Gujarat customer. Should be **CGST+SGST**.

When you tried to fix it by editing the invoice and changing tax mode, you got blocked by stock validation errors.

## Root Cause
Two bugs working together:

1. **Tax Override Bug:** When editing a finalized invoice, POSNew shows a manual "Tax treatment" dropdown. Someone picked IGST instead of CGST+SGST, bypassing the automatic Gujarat logic.

2. **Stock Validation Bug:** When you tried to fix the tax AND tick "Off-book" for the item, the backend stock validation ran on finalized invoices and blocked the save.

## Fixes Applied

### Fix 1: Tax Warning (commit ffc5a7d)
When editing a finalized invoice, if you pick IGST for a Gujarat customer, you now see:

```
⚠️ Warning: Customer is in Gujarat (same state as seller).
IGST is only for inter-state sales (Gujarat → other states).
Gujarat customers should use CGST + SGST.

Are you sure you want to charge IGST?
```

This prevents future mistakes while still allowing legitimate overrides (e.g., when customer provides out-of-state GSTIN).

### Fix 2: Skip Stock Validation for Finalized Invoices (commit 3e124c6)
Finalized invoices already passed validation when they were created. When editing them now, the backend skips the barcode/stock validation that was blocking you.

**Why it's safe:** The invoice was already validated and finalized. Editing metadata (off-book flag, tax mode, photos, HUID) doesn't need re-validation. New invoices and drafts still validate strictly.

## How to Fix Invoice 0090 Now

1. Open **Edit Invoice** for `NJ/1/INV/0090`
2. Scroll to the item line
3. **Tick "Off-book / unstock"** checkbox (if needed to bypass stock validation)
4. Change **Tax treatment** dropdown from `IGST (3%)` → `CGST + SGST (3%)`
5. Confirm the warning popup (it will explain the Gujarat rule)
6. Click **Save**

Backend will:
- Accept the change (stock validation skipped for finalized invoices)
- Recalculate tax breakdown: `cgst_amount: 1.5%`, `sgst_amount: 1.5%`, `igst_amount: 0`
- Grand total stays the same (3% total)
- Next GST filing will show correct CGST+SGST for Gujarat sale

## GST Rule (Reference)
- **Gujarat → Gujarat:** CGST 1.5% + SGST 1.5% ✅
- **Gujarat → Other State:** IGST 3% ✅
- **Gujarat → Gujarat with IGST:** Wrong ❌

## Files Changed
- `backend/app/routers/billing.py:2084` — Skip stock validation for finalized invoices
- `frontend/src/pages/POSNew.js:1823-1839` — Tax mode warning for Gujarat+IGST
- `frontend/src/pages/Updates.js` — Changelog entries

## Ready to Deploy
```bash
git push
ssh -i ~/Downloads/ssh-key-2026-03-22.key ubuntu@140.245.215.236
cd ~/navrang && git pull
docker compose build --no-cache backend && docker compose up -d
```

Commits: ffc5a7d, 3e124c6
