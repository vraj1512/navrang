# GST Bug: Gujarat Invoice Charged IGST Instead of CGST+SGST

## Simple Explanation (ELI5)

**What happened:**
Invoice `NJ/1/INV/0090` charged IGST (inter-state tax) to a Gujarat customer. This is wrong — Gujarat to Gujarat sales must use CGST + SGST (intra-state tax).

**Why it happened:**
When an admin edits a finalized invoice, POSNew shows a "Tax treatment" dropdown with 3 options:
1. CGST + SGST (3%)
2. IGST (3%)
3. No GST

Someone selected **IGST** manually, overriding the automatic state-based logic.

**GST Rule:**
- **Seller:** Navrang Jewellers, Junagadh, Gujarat (State Code 24)
- **Buyer:** Gujarat customer (State Code 24)
- **Correct tax:** CGST 1.5% + SGST 1.5% = 3% total
- **Wrong tax:** IGST 3% (only for inter-state sales like Gujarat → Maharashtra)

---

## Technical Details

### Code Flow

**Normal billing (POS.js / POSNew.js):**
```javascript
const buyerStateCode = customer.gstin?.substring(0, 2) 
  || GSTIN_STATE_MAP_reverse[customer.state] 
  || SELLER_STATE_CODE;  // '24' = Gujarat

const taxMode = buyerStateCode !== SELLER_STATE_CODE ? 'igst' : 'cgst_sgst';
```

**Invoice editing (POSNew.js line 736):**
```javascript
const taxMode = correctionInvoice ? correctionTaxMode : derivedTaxMode;
```

When `correctionInvoice === true`, the manual dropdown value (`correctionTaxMode`) overrides the automatic logic.

### Where Admin Can Override

File: `frontend/src/pages/POSNew.js`
Lines: 1823-1827

```jsx
<select value={correctionTaxMode} disabled={isSecondFirmMode} 
  onChange={e => setCorrectionTaxMode(e.target.value)}>
  <option value="cgst_sgst">CGST + SGST (3%)</option>
  <option value="igst">IGST (3%)</option>
  <option value="none">No GST</option>
</select>
```

---

## Root Cause

The manual dropdown is **necessary** for legitimate edge cases:
- Customer provided wrong GSTIN state code
- Inter-state branch billing
- Export/SEZ invoices

But it also allows **human error** — admin can accidentally pick the wrong option.

---

## Recommended Fix

### Option 1: Add validation warning (recommended)
When admin selects IGST but customer state = Gujarat, show a confirmation:

```
⚠️ Warning: Customer is in Gujarat (same state). 
IGST is only for inter-state sales. 
Are you sure you want IGST instead of CGST+SGST?
```

### Option 2: Auto-populate dropdown from customer state
Set `correctionTaxMode` initial value based on customer's state when loading invoice:

```javascript
const loadedTaxMode = inferInvoiceTaxMode(inv);
const autoTaxMode = (customer.state === 'Gujarat' && !customer.gstin?.startsWith('24')) 
  ? 'cgst_sgst'  // Force Gujarat default
  : loadedTaxMode;
setCorrectionTaxMode(autoTaxMode);
```

### Option 3: Add audit trail
Log every manual tax-mode override to `audit_logs`:
```python
await create_audit_log(
    action="override_tax_mode",
    resource_type="invoice",
    resource_id=invoice_id,
    user=current_user,
    details={
        "old_tax_mode": old_mode,
        "new_tax_mode": new_mode,
        "customer_state": customer_state,
        "reason": "manual_admin_edit"
    }
)
```

---

## How to Fix Invoice NJ/1/INV/0090

1. Admin opens `/pos-new?resume=<invoice_id>&correct=1`
2. Change "Tax treatment" dropdown from **IGST** to **CGST + SGST**
3. Save — backend recalculates:
   - Splits IGST 3% → CGST 1.5% + SGST 1.5%
   - Grand total stays same (no customer refund needed)
   - GST filing gets corrected for next return

---

## Prevention

**Immediate:**
- Train staff: "Only use IGST when buyer is in a different state"
- Add sticky note to dropdown: "Gujarat customers = CGST+SGST"

**Code-level:**
- Implement Option 1 (validation warning) in next deploy

**Long-term:**
- Option 3 (audit trail) for compliance review
