# Navrang Jewellers ERP - Bug Analysis & Code Changes

## Recent Code Changes (From Backup File Analysis)

### 1. Backend: orders.py - Inventory Transaction Rollback

**File**: `backend/app/routers/orders.py`
**Change Date**: February 7, 2026
**Type**: Major Feature Addition

**What Changed**:
- Added `release_inventory_for_order()` function
- Implements MongoDB transactions for atomicity
- Releases allocated inventory when orders are cancelled
- New imports: `re`, `pymongo.ReturnDocument`
- New model imports: `InventoryTransaction`, `TransactionType`
- Added `require_order_access` dependency check

**Purpose**: Prevent inventory corruption when cancelling orders

**Risk Level**: 🔴 **HIGH**
- MongoDB transactions are complex
- Partial failures could leave inventory in inconsistent state
- Critical business logic for real money/gold data

**Verification Needed**:
- Test order cancellation rollback
- Verify inventory balances update correctly
- Check edge cases (multiple concurrent cancellations)

---

### 2. Frontend: Customer Installments - Modal System Migration

**File**: `frontend/src/pages/CustomerInstallments.js`
**Change Date**: January 22, 2026
**Type**: Architectural Refactor

**What Changed**:
- Migrated from local state modals to `ModalContext` system
- Removed individual modal state variables:
  - `showRecordPayment`, `showEditPayment`, `showDebitPayment`, `showFollowUpModal`
- Removed local form states: `paymentForm`, `debitPaymentForm`
- Created new modal content components:
  - `DebitPaymentContent`
  - `InstallmentPaymentContent`
  - `ReminderContent`
  - `VoucherContent`
- Modals now use `openModal()` / `closeModal()` from context

**Purpose**: Fix event propagation issues, centralize modal management

**Risk Level**: 🟡 **MEDIUM**
- Major architectural change
- Event handling completely redesigned
- Could introduce regression bugs in payment flows

**Verification Needed**:
- Test all payment modals (installment, debit, pending bill)
- Verify form submission works
- Check modal close behavior
- Ensure no event propagation issues

---

### 3. Frontend: Ledger View - Security & Dark Mode

**File**: `frontend/src/pages/LedgerView.js`
**Change Date**: February 7, 2026
**Type**: Security Fix + UX Enhancement

**What Changed**:
#### Security Fix:
- Added `sanitizeCsvField()` function
- Prevents CSV injection attacks
- Prefixes dangerous characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with single quote
- Applied to all CSV export fields

#### Dark Mode:
- Added dark mode classes throughout
- Updated input fields, dropdowns, text colors
- Dark mode support for item cards

**Purpose**: 
- Security: Prevent formula injection in exported CSV files
- UX: Support dark theme preference

**Risk Level**: 🟢 **LOW**
- Security fix is good practice
- Dark mode is cosmetic

**Verification Needed**:
- Test CSV export with malicious input (e.g., `=1+1`)
- Verify dark mode appearance
- Check all form inputs work in both themes

---

## Bug Fixes Identified in Code

### Recent Fixes (Marked with "🛡️ BUG FIX" in code)

1. **Safe Number Parsing** (Multiple files)
   - Files affected:
     - `RecordPaymentDialog.js`
     - `AddPlanDialog.js`
     - `EditPaymentDialog.js`
   - Issue: NaN values causing calculation errors
   - Fix: Added NaN checks and fallback values
   
2. **Safe Date Parsing**
   - File: `VoucherPreview.js`, `PlanDetailsDialog.js`
   - Issue: Invalid dates causing crashes
   - Fix: Added fallback for invalid date strings

3. **Debug Logging**
   - File: `LedgerView.js`
   - Debug statement to verify supplier info present
   - Suggests previous issue with missing supplier data

---

## Known Issues & TODOs

### From Backup Files (orders.py.bak)

**Incomplete Features in OLD Version** (may still be relevant):

1. **Voice Order Entry** - Line 2128, 2164
   - TODO: Implement audio upload to R2
   - TODO: Implement transcription
   - Status: May be implemented in current version

2. **Scan Order Entry** - Line 2012, 2057
   - TODO: Implement file upload to R2
   - TODO: Implement OCR extraction
   - Status: May be implemented in current version

3. **AI Order Extraction** - Line 2228
   - TODO: Implement AI extraction
   - Status: May be implemented in current version

**Action Required**: Verify if these TODOs are resolved in current `orders.py`

---

## Potential Bug Patterns & Risk Areas

### 1. Large Files (Maintainability Risk)

**Backend**:
- `orders.py` - 88KB (largest router)
- `approvals.py` - 33KB
- `files.py` - 25KB
- `purge.py` - 25KB

**Frontend**:
- `JewelleryEntry.js` - 81KB (largest page)
- `NotificationCenter.js` - 74KB
- `CustomerInstallments.js` - 63KB
- `LedgerView.js` - 61KB

**Risks**:
- Hard to maintain
- Merge conflicts
- Performance issues (parsing, bundling)
- Difficult to test

**Recommendation**: Consider code splitting

---

### 2. Backup File Management

**Files with `.bak` versions**:
- `backend/app/routers/orders.py.bak` (82KB)
- `frontend/src/pages/CustomerInstallments.js.bak` (51KB)
- `frontend/src/pages/LedgerView.js.bak` (59KB)
- `frontend/src/utils/notificationScheduler.js.bak` (11KB)

**Issues**:
- Backup files committed to Git (should use Git history instead)
- Takes up space
- Confusing which version is current
- Risk of using wrong version

**Recommendation**: Remove .bak files, rely on Git history

---

### 3. Dual Versions (Migration Incomplete?)

**Customer Installments**:
- OLD: `CustomerInstallments.js` (63KB single file)
- NEW: `CustomerInstallments/` (directory with components)
- Both routes active: `/customer-installments` and `/customer-installments-v2`

**Risks**:
- Confusion which to use
- Duplicate code
- Inconsistent features
- User confusion

**Recommendation**: Complete migration, deprecate old version

---

### 4. Database Transaction Complexity

**New Inventory Rollback Logic**:
- Uses MongoDB transactions (not all MongoDB deployments support this)
- Complex error handling with sessions
- Nested transaction support (external vs internal session)

**Potential Issues**:
- MongoDB version requirements (transactions need replica sets)
- Transaction timeout issues
- Partial failures in concurrent scenarios
- Session management bugs

**Recommendation**: 
- Add comprehensive integration tests
- Document MongoDB version requirements
- Add transaction monitoring/logging

---

### 5. Redis Optional Dependency

**Security Issue**:
- Rate limiting falls back to in-memory if Redis unavailable
- In-memory rate limits **reset on server restart**
- Vulnerable to brute force attacks after deployments

**Current Status**: Warning logged but allowed to proceed

**Recommendation**: Make Redis required in production

---

### 6. Missing/Incomplete Service Configs

1. **Stripe Integration**:
   - SDK installed (v14.1.0)
   - No config in `.env.example`
   - Status unknown

2. **AI Services**:
   - Voice/Vision features exist
   - Config optional
   - May not work if credentials missing

3. **WhatsApp**:
   - Multiple providers configured
   - Unclear which is active in production

**Recommendation**: Audit production `.env` for missing configs

---

## Critical Areas for Testing

### 1. Order Cancellation Flow
- **Why**: New inventory rollback logic
- **Test**: Cancel order and verify inventory returns to available pool
- **Edge Cases**: 
  - Cancel order with multiple items
  - Concurrent cancellations
  - Cancellation failure scenarios

### 2. Payment Modals
- **Why**: Major refactor to ModalContext
- **Test**: Record payments for installments, debits, pending bills
- **Edge Cases**:
  - Multiple modals open
  - Form validation
  - Event handling

### 3. CSV Exports
- **Why**: New injection sanitization
- **Test**: Export ledger with malicious input
- **Example**: Create entry with description `=1+1` or `+cmd|'/c calc'!A1`

### 4. NaN Handling
- **Why**: Multiple bug fixes for number parsing
- **Test**: Enter invalid numbers in payment forms
- **Edge Cases**:
  - Empty strings
  - Non-numeric input
  - Very large numbers

### 5. Rate Limiting
- **Why**: Redis optional, fails open
- **Test**: Restart server and verify rate limits still work
- **Production**: Ensure Redis is connected

---

## Environment-Specific Risks

### Development
- ✅ Graceful degradation (Redis optional, AI optional)
- ⚠️ In-memory rate limiting resets

### Production
- 🔴 **CRITICAL**: Redis must be configured for rate limiting
- 🔴 **CRITICAL**: MongoDB must support transactions (replica set required)
- ⚠️ Cookie domain must be set
- ⚠️ Sentry recommended for error monitoring

---

## Recommendations for Bug Hunting

### High Priority
1. ✅ Test new inventory rollback logic thoroughly
2. ✅ Verify all payment modals work after ModalContext migration
3. ✅ Test CSV export sanitization
4. ⚠️ Check if TODOs in orders.py.bak are resolved
5. ⚠️ Verify MongoDB is running as replica set (for transactions)
6. ⚠️ Ensure Redis is configured in production

### Medium Priority
1. Complete Customer Installments migration (remove old version)
2. Remove .bak files from repository
3. Verify Stripe integration status
4. Audit active WhatsApp provider
5. Test AI services (voice/scan features)

### Low Priority
1. Refactor large files (better code organization)
2. Add comprehensive error logging
3. Improve test coverage
4. Document deployment requirements

---

## Next Steps

1. [ ] Run the application locally
2. [ ] Test critical business flows:
   - Create order
   - Cancel order (verify inventory)
   - Record installment payment
   - Record debit payment
   - Export ledger CSV
3. [ ] Review server logs for errors
4. [ ] Check MongoDB transaction support
5. [ ] Verify Redis connectivity
6. [ ] Test error scenarios
