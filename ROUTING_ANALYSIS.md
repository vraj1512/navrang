# Navrang Frontend Routing & Protected Route Analysis

**Analysis Date:** 2026-08-20  
**Analyzed Path:** /Users/vrajanandpara/Documents/GitHub/navrang/frontend/src/

---

## Executive Summary

Analyzed 78 page components, 1 main router (App.js), 1 protected route guard (ProtectedRoute.js), and 3 navigation components (Sidebar.js, BottomNavigation.js, AppLayout.js).

**Critical Findings:**
- ✅ All lazy-imported components have route definitions
- ⚠️ **CRITICAL**: Inconsistent AppLayout usage - 37 pages lack sidebar/bottom nav
- ⚠️ Module ID naming inconsistency between frontend and backend
- ⚠️ Hub dashboards admin-locked despite staff module permissions
- ✅ IE1 firm switching properly integrated
- ✅ Panic mode properly integrated

---

## 1. CRITICAL: Navigation Integration Issues

### Issue: AppLayout Not Wrapped at Route Level

**Location:** `frontend/src/App.js` (all route definitions)

**Problem:** App.js routes components directly without AppLayout wrapper. Pages must handle their own layout.

**Impact:** 37 routed pages do NOT use AppLayout internally, meaning they lack:
- Sidebar navigation (desktop)
- Bottom navigation bar (mobile)
- Consistent navigation experience

### Pages WITHOUT AppLayout (Confirmed):

**Dashboards (no nav):**
- Dashboard.js
- StaffDashboard.js
- KarigarDashboard.js
- Module1Dashboard.js
- orders/OrderHub.js
- orders/OrderDashboard.js
- hubs/OrderHubDashboard.js
- hubs/OperationsHubDashboard.js
- hubs/AnalyticsHubDashboard.js

**Functional pages (no nav):**
- POS.js, POSNew.js
- CustomerDebits.js
- PaymentReminders.js
- Updates.js
- PanicLock.js (intentional)
- SupplierMaster.js
- JewelleryEntry.js
- LedgerView.js
- MasterLedgerAnalytics.js
- SettlementForm.js
- SupplierReturnForm.js
- PurgeModule.js
- UserManagement.js
- CustomerInstallments.js
- JewelleryCard.js
- DataManagement.js
- ExportCenterPage.js
- CashFlow.js
- ParcelDelivery.js
- BringBackChallanList.js

**Order module pages (no nav):**
- orders/OrderDetail.js
- orders/OrderForm.js
- orders/VoiceOrderEntry.js
- orders/ScanOrderEntry.js
- orders/OrderTemplates.js
- orders/OrderTemplateForm.js
- orders/KarigarDashboard.js
- orders/OrderReports.js

### Recommendation:
**Option A (Preferred):** Wrap routes in App.js with AppLayout
**Option B:** Add AppLayout wrapper to each page individually
**Option C:** Keep some pages intentionally without navigation (POS, dashboards as full-screen)

---

## 2. WARNING: Module ID Inconsistency

### Issue: Frontend/Backend Module ID Mismatch

**Frontend uses mixed formats:**
- `billing.create` (dotted) in App.js:769
- `billing.view` (dotted) in App.js:789
- `billing.manage_estimates` (underscore) in App.js:799
- `customer_finance` (underscore) in Sidebar.js:57

**AuthContext.hasModuleAccess() uses exact string match** - if backend sends `billing_create` but frontend checks `billing.create`, permission check FAILS.

### Recommendation:
1. **Audit backend dependencies.py** - List all MODULE_* constants
2. **Standardize to one format** (prefer underscores)
3. **Update all route guards** in App.js
4. **Update all sidebar module refs** in Sidebar.js

**Files to update:**
- `frontend/src/App.js` (lines 769, 789, 799, etc.)
- `frontend/src/components/Sidebar.js` (lines 54-120)
- `frontend/src/components/BottomNavigation.js` (line 32)

---

## 3. WARNING: Hub Dashboard Permission Logic

**Affected Routes (App.js lines 238, 248, 258):**
- /orders/hub-dashboard - `requiredRoles={['admin']}`
- /operations/hub-dashboard - `requiredRoles={['admin']}`
- /analytics/hub-dashboard - `requiredRoles={['admin']}`

**Issue:** Staff with module flags CANNOT access hub dashboards because role check comes first.

**CLAUDE.md Note:** Owner decision needed - keep admin-only or allow staff with modules

---

## 4. Route Configuration Issues

### 4.1 Orphaned File: InvoiceList.js

**Location:** `frontend/src/pages/InvoiceList.js`

File exists but App.js routes to InvoiceListV2 (line 35).

**Recommendation:** Remove dead code or add `/invoices-old` rollback route.

### 4.2 Sidebar /suppliers Route

**Location:** `frontend/src/components/Sidebar.js:289`

Route `/suppliers` maps to Module1Dashboard - not clearly documented why.

---

## 5. ProtectedRoute Logic Analysis

**File:** `frontend/src/auth/ProtectedRoute.js`

**Four-Layer Guard:**

1. **Loading State** (lines 11-20): Shows spinner while checking auth
2. **Authentication** (lines 22-24): Redirect to /login if not authenticated
3. **Panic Mode** (lines 27-29): Redirect to /invoices if route is limited
4. **Role Check** (lines 35-63): Show "Access Denied" if role requirements not met
5. **Module Check** (lines 67-94): Show "Module Access Required" if module requirements not met

**Module Check Logic (line 69):**
```javascript
const hasAccess = modules.some(moduleId => hasModuleAccess(moduleId));
```

**Uses OR logic** (`.some()`) - user needs ANY of the modules, not ALL.

**Recommendation:** Document this behavior. Most routes only require one module, so OR logic is probably correct.

---

## 6. Navigation Component Analysis

### 6.1 Sidebar.js ✅

**Location:** `frontend/src/components/Sidebar.js`

**Key Features:**
- Permission filtering (lines 154-172)
- IE1 firm indicator (lines 235-244)
- Triple-click activation (lines 174-184)
- Auto-expand active section (lines 188-194)
- Mobile drawer integration (lines 196-199)

**navConfig Structure:** 48 nav items across 5 sections with `module` or `adminOnly` flags

**Verified correct.**

### 6.2 BottomNavigation.js ✅

**Location:** `frontend/src/components/BottomNavigation.js`

**Fixed 5 Tabs:** Home / POS / Customers / Reports / Menu

**IE1 Indicator:** Shows amber dot + "IE1" label on Menu tab when active

**Verified correct.**

### 6.3 AppLayout.js ✅

**Location:** `frontend/src/components/AppLayout.js`

Simple wrapper rendering Sidebar + BottomNavigation + children with mobile drawer support.

**Verified correct.**

---

## 7. IE1 Firm Switching Integration ✅

**Activation Flow:**
1. Triple-click version badge in Sidebar
2. SecondFirmModal prompts for passcode
3. SHA-256 hash compared to `REACT_APP_SECOND_FIRM_HASH`
4. On match: `setApiFirmId('IE1')` + `setApiFirmToken()`
5. axios auto-injects `?firm_id=IE1` + `X-Firm-Token` header

**Visual Indicators:**
- Sidebar: "IE1 Firm" + ACTIVE badge
- Bottom nav: Amber dot + "IE1" label
- Version badge: "v2.1 · IE1"

**✅ Working as designed per CLAUDE.md**

---

## 8. Panic Mode Integration ✅

**Location:** `frontend/src/contexts/PanicContext.js`

**38 Routes Hidden:** Cash flow, debits, GST queue, trash, all hubs, reports, etc.

**Activation:** Visit `/v` → enter code (NAVRANG2026) → blocked routes redirect to /invoices

**✅ Working as designed**

---

## 9. Missing Route Definitions ✅

All 78 lazy-imported components have route definitions.

**Orphaned:** InvoiceList.js (non-V2) only

**✅ No missing routes**

---

## 10. Admin-Only Routes (No Module Fallback)

| Route | Line | Guard | Keep Admin-Only? |
|-------|------|-------|------------------|
| /gold-rates | 740 | admin | ✅ Yes (pricing) |
| /gold-purchase | 829 | admin | ✅ Yes (reconciliation) |
| /export-center | 759 | admin | ⚠️ Consider module-based |
| /api-credits | 276 | admin | ✅ Yes (billing) |
| /admin | 268 | admin | ✅ Yes (control panel) |
| /trash | 891 | admin | ✅ Yes (permanent delete) |
| /users | 357 | admin | ✅ Yes (security) |
| /command-center | 182 | admin | ✅ Yes (full dashboard) |

---

## 11. Legacy Redirects ✅

**App.js lines 283-285:** Old hub paths redirect for backward compatibility

**✅ Keep as-is**

---

## Summary of Action Items

### Priority 1 (Critical):
1. ⚠️ **Audit module ID consistency** - Compare backend MODULE_* to frontend usage
2. ⚠️ **Fix navigation on 37 pages** - Wrap routes in AppLayout or add to each page
3. ⚠️ **Standardize module naming** - Pick underscore OR dot notation, update everywhere

### Priority 2 (High):
4. 📝 **Document OR logic in ProtectedRoute** - Add comment explaining `.some()`
5. 🤔 **Review hub dashboard permissions** - Owner decision on admin vs module-based

### Priority 3 (Medium):
6. 🧹 **Remove InvoiceList.js** - Dead code cleanup
7. ✅ **Test staff module permissions** - Verify checks work end-to-end

### Priority 4 (Low):
8. 📝 **Document /suppliers route** - Why it maps to Module1Dashboard
9. 📝 **Add routing comments** - Help future developers

---

## Files Analyzed

**Core Routing:**
- `frontend/src/App.js` (978 lines)
- `frontend/src/auth/ProtectedRoute.js` (99 lines)

**Navigation:**
- `frontend/src/components/Sidebar.js` (360 lines)
- `frontend/src/components/BottomNavigation.js` (118 lines)
- `frontend/src/components/AppLayout.js` (40 lines)

**Context:**
- `frontend/src/contexts/AuthContext.js` (242 lines)
- `frontend/src/contexts/PanicContext.js` (120 lines)

**Pages:** 78 component files

---

**End of Report**
