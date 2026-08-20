# Routing Issues Quick Reference

## CRITICAL ISSUES

### 1. AppLayout Missing on 37 Pages
**Impact:** Pages lack navigation (sidebar/bottom nav)

**Affected files:**
- frontend/src/pages/Dashboard.js
- frontend/src/pages/StaffDashboard.js
- frontend/src/pages/KarigarDashboard.js
- frontend/src/pages/Module1Dashboard.js
- frontend/src/pages/POS.js
- frontend/src/pages/POSNew.js
- frontend/src/pages/CustomerDebits.js
- frontend/src/pages/PaymentReminders.js
- frontend/src/pages/Updates.js
- frontend/src/pages/SupplierMaster.js
- frontend/src/pages/JewelleryEntry.js
- frontend/src/pages/LedgerView.js
- frontend/src/pages/MasterLedgerAnalytics.js
- frontend/src/pages/SettlementForm.js
- frontend/src/pages/SupplierReturnForm.js
- frontend/src/pages/PurgeModule.js
- frontend/src/pages/UserManagement.js
- frontend/src/pages/CustomerInstallments.js
- frontend/src/pages/JewelleryCard.js
- frontend/src/pages/DataManagement.js
- frontend/src/pages/ExportCenterPage.js
- frontend/src/pages/CashFlow.js
- frontend/src/pages/ParcelDelivery.js
- frontend/src/pages/BringBackChallanList.js
- frontend/src/pages/orders/OrderHub.js
- frontend/src/pages/orders/OrderDashboard.js
- frontend/src/pages/orders/OrderDetail.js
- frontend/src/pages/orders/OrderForm.js
- frontend/src/pages/orders/VoiceOrderEntry.js
- frontend/src/pages/orders/ScanOrderEntry.js
- frontend/src/pages/orders/OrderTemplates.js
- frontend/src/pages/orders/OrderTemplateForm.js
- frontend/src/pages/orders/KarigarDashboard.js
- frontend/src/pages/orders/OrderReports.js
- frontend/src/pages/hubs/OrderHubDashboard.js
- frontend/src/pages/hubs/OperationsHubDashboard.js
- frontend/src/pages/hubs/AnalyticsHubDashboard.js

**Fix:** Either wrap in App.js or add AppLayout to each page

---

### 2. Module ID Inconsistency

**Problem:** Mixed naming conventions cause permission check failures

**Files to fix:**

`frontend/src/App.js`:
- Line 769: `billing.create` → should match backend
- Line 789: `billing.view` → should match backend
- Line 799: `billing.manage_estimates` → should match backend
- Line 54 (Sidebar import context): `pos` → verify backend
- Line 307: `jewellery` → verify backend
- Line 315: `ledger` → verify backend
- Line 331: `settlements` → verify backend
- Line 387: `approvals_manage` → verify backend
- Line 439: `orders` → verify backend
- Line 569: `customers` → verify backend
- Line 699: `cash_flow` → verify backend
- Line 819: `customer_finance` → verify backend

`frontend/src/components/Sidebar.js`:
- Line 54: `module: 'pos'`
- Line 55: `module: 'billing.view'`
- Line 56: `module: 'billing'`
- Line 57: `module: 'customer_finance'`
- Line 64: `module: 'orders'`
- Lines 75-80: `customers`, `installments` modules
- Lines 87-106: inventory-related modules
- Line 116: `module: 'approvals_manage'`
- Line 118: `module: 'audit_logs_view'`

`frontend/src/components/BottomNavigation.js`:
- Line 32: `module: 'billing'`
- Line 33: `module: 'customers'`
- Line 34: `module: 'reports'`

**Action:** Audit backend `dependencies.py` MODULE_* constants and standardize

---

## WARNINGS

### 3. Hub Dashboards Admin-Locked

**Files:**
- `frontend/src/App.js:238` - /orders/hub-dashboard
- `frontend/src/App.js:248` - /operations/hub-dashboard
- `frontend/src/App.js:258` - /analytics/hub-dashboard

**Fix:** Owner decision - keep `requiredRoles={['admin']}` or change to `requiredModules`

---

### 4. ProtectedRoute OR Logic

**File:** `frontend/src/auth/ProtectedRoute.js:69`

**Code:**
```javascript
const hasAccess = modules.some(moduleId => hasModuleAccess(moduleId));
```

**Issue:** Uses OR logic - user needs ANY module, not ALL

**Fix:** Add comment documenting this is intentional

---

## CLEANUP

### 5. Dead Code

**File:** `frontend/src/pages/InvoiceList.js`

**Issue:** Orphaned - App.js imports InvoiceListV2 instead

**Fix:** Delete file or add /invoices-old rollback route

---

### 6. Undocumented Route

**File:** `frontend/src/components/Sidebar.js:289`

**Issue:** `/suppliers` maps to Module1Dashboard - not documented

**Fix:** Add comment explaining the mapping

---

## SUMMARY BY SEVERITY

**CRITICAL (3):**
1. 37 pages missing AppLayout
2. Module ID mismatch frontend/backend
3. Standardize module naming convention

**WARNING (2):**
4. Hub dashboard permissions
5. Document OR logic in ProtectedRoute

**LOW (2):**
6. Remove InvoiceList.js dead code
7. Document /suppliers route mapping

---

**Full analysis:** See ROUTING_ANALYSIS.md
