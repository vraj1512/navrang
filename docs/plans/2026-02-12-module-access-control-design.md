# Module Access Control - Complete Design

> **For Claude:** This is a DESIGN document. Use superpowers:writing-plans to create implementation plan.

**Goal:** Add 17 missing modules to UserManagement.js permissions and enable granular per-user module access control

**Architecture:** Existing `allowed_modules` array on User model + frontend module checkboxes for full access control

**Tech Stack:** React frontend, FastAPI backend, MongoDB

---

## Current State

### 10 Modules Currently Listed in UserManagement.js
1. `suppliers` - Supplier Management
2. `jewellery` - Jewellery Entry
3. `settlements` - Settlement Form
4. `ledger` - Ledger View
5. `purge` - Purge Module
6. `customers` - Customer Management
7. `installments` - Customer Installments
8. `orders` - Order Management
9. `inventory` - Gold Inventory
10. `reports` - Reports & Analytics

### 17 Missing Modules Found
1. `admin_hub` - Admin Hub Dashboard
2. `finance_hub` - Finance Hub Dashboard
3. `order_hub` - Order Hub Dashboard
4. `operations_hub` - Operations Hub Dashboard
5. `analytics_hub` - Analytics Hub Dashboard
6. `system_hub` - System Hub Dashboard
7. `order_hub_manager` - Order Hub Manager
8. `ai_services` - AI Services
9. `biometric_auth` - WebAuthn/Biometric Authentication
10. `image_manager` - R2 Image Manager
11. `data_management` - Data Management
12. `customer_portal` - Customer Portal
13. `whatsapp_integration` - WhatsApp Integration
14. `notification_center` - Notification Center
15. `payment_reminders` - Payment Reminders
16. `export_center` - Export Center
17. `voucher_generator` - Voucher Generator

---

## Implementation Plan

### Phase 1: Update UserManagement.js Module List

**File:** `frontend/src/pages/UserManagement.js`

**Step 1:** Add 17 missing modules to `availableModules` array (after line 66)

```javascript
const availableModules = [
  { id: 'suppliers', name: 'Supplier Management', description: 'Manage suppliers & karigars' },
  { id: 'jewellery', name: 'Jewellery Entry', description: 'Add jewellery entries' },
  { id: 'settlements', name: 'Settlement Form', description: 'Create settlements' },
  { id: 'ledger', name: 'Ledger View', description: 'View balances & entries' },
  { id: 'purge', name: 'Purge Module', description: 'Archive settled accounts' },
  { id: 'customers', name: 'Customer Management', description: 'Customer CR/DR management' },
  { id: 'installments', name: 'Customer Installments', description: 'Installment plans & reminders' },
  { id: 'orders', name: 'Order Management', description: 'Create & manage orders' },
  { id: 'inventory', name: 'Gold Inventory', description: 'Track gold stock & transactions' },
  { id: 'reports', name: 'Reports & Analytics', description: 'Business reports & analytics' },
  // NEW - Hub Dashboards
  { id: 'admin_hub', name: 'Admin Hub', description: 'Admin dashboard & system metrics' },
  { id: 'finance_hub', name: 'Finance Hub', description: 'Financial metrics, collections, receivables' },
  { id: 'order_hub', name: 'Order Hub', description: 'Order tracking & delivery schedules' },
  { id: 'operations_hub', name: 'Operations Hub', description: 'Production metrics, inventory, supplier status' },
  { id: 'analytics_hub', name: 'Analytics Hub', description: 'Business analytics & revenue' },
  { id: 'system_hub', name: 'System Hub', description: 'System health, database, backups' },
  { id: 'order_hub_manager', name: 'Order Hub Manager', description: 'Comprehensive order management' },
  // NEW - AI & Security
  { id: 'ai_services', name: 'AI Services', description: 'Voice recognition & image scanning' },
  { id: 'biometric_auth', name: 'Biometric Auth', description: 'WebAuthn face/touch ID login' },
  // NEW - Data & Media
  { id: 'image_manager', name: 'R2 Image Manager', description: 'Cloud image management' },
  { id: 'data_management', name: 'Data Management', description: 'Database entry management' },
  // NEW - Customer Portal
  { id: 'customer_portal', name: 'Customer Portal', description: 'Public order tracking' },
  // NEW - Communication
  { id: 'whatsapp_integration', name: 'WhatsApp Integration', description: 'Automated messaging & receipts' },
  { id: 'notification_center', name: 'Notification Center', description: 'Approval management hub' },
  { id: 'payment_reminders', name: 'Payment Reminders', description: 'Automated payment scheduling' },
  // NEW - Exports
  { id: 'export_center', name: 'Export Center', description: 'Data export & reports' },
  { id: 'voucher_generator', name: 'Voucher Generator', description: 'Payment receipt generation' }
];
```

### Phase 2: Update Backend Module Access Dependencies

**File:** `backend/app/dependencies.py`

**Step 1:** Add 17 new `require_module_access()` functions (after line 223)

```python
# NEW - Hub Dashboard Access
require_admin_hub_access = require_module_access('admin_hub', [UserRole.ADMIN])
require_finance_hub_access = require_module_access('finance_hub', [UserRole.ADMIN, UserRole.STAFF])
require_order_hub_access = require_module_access('order_hub', [UserRole.ADMIN, UserRole.STAFF])
require_operations_hub_access = require_module_access('operations_hub', [UserRole.ADMIN])
require_analytics_hub_access = require_module_access('analytics_hub', [UserRole.ADMIN])
require_system_hub_access = require_module_access('system_hub', [UserRole.ADMIN])

# NEW - AI & Security
require_ai_services_access = require_module_access('ai_services', [UserRole.ADMIN])
require_biometric_auth_access = require_module_access('biometric_auth', [UserRole.ADMIN, UserRole.STAFF])
require_image_manager_access = require_module_access('image_manager', [UserRole.ADMIN])
require_data_management_access = require_module_access('data_management', [UserRole.ADMIN])

# Customer Portal
require_customer_portal_access = require_module_access('customer_portal', [])  # Public access

# Communication
require_whatsapp_access = require_module_access('whatsapp_integration', [UserRole.ADMIN])
require_notification_center_access = require_module_access('notification_center', [UserRole.STAFF])
require_payment_reminders_access = require_module_access('payment_reminders', [UserRole.STAFF])

# Exports
require_export_center_access = require_module_access('export_center', [UserRole.ADMIN])
require_voucher_generator_access = require_module_access('voucher_generator', [UserRole.ADMIN])
```

### Phase 3: Update App.js Route Module Requirements

**File:** `frontend/src/App.js`

**Step 1:** Add route definitions for new modules (after existing route definitions)

```javascript
// NEW - Hub Dashboard Routes
const AdminHubDashboard = lazy(() => import('./pages/hubs/AdminHubDashboard'));
const FinanceHubDashboard = lazy(() => import('./pages/hubs/FinanceHubDashboard'));
const OrderHubDashboard = lazy(() => import('./pages/hubs/OrderHubDashboard'));
const OperationsHubDashboard = lazy(() => import('./pages/hubs/OperationsHubDashboard'));
const AnalyticsHubDashboard = lazy(() => import('./pages/hubs/AnalyticsHubDashboard'));
const SystemHubDashboard = lazy(() => import('./pages/hubs/SystemHubDashboard'));

// NEW - AI & Security
const AIServices = lazy(() => import('./components/ai/AIServices'));
const BiometricSettings = lazy(() => import('./components/BiometricSettings'));
const BiometricSetupModal = lazy(() => import('./components/BiometricSetupModal'));
const R2ImageManager = lazy(() => import('./pages/R2ImageManager'));
const DataManagement = lazy(() => import('./pages/DataManagement'));

// NEW - Customer Portal
const CustomerPortal = lazy(() => import('./pages/CustomerPortal'));

// NEW - Communication
const WhatsAppIntegration = lazy(() => import('./components/WhatsAppIntegration'));
const NotificationCenter = lazy(() => import('./pages/NotificationCenter'));
const PaymentReminders = lazy(() => import('./pages/PaymentReminders'));

// NEW - Exports
const ExportCenter = lazy(() => import('./pages/ExportCenterPage'));
const VoucherGenerator = lazy(() => import('./utils/voucherGenerator'));

// Add routes after existing ones
<Routes>
  {/* Existing routes... */}

  {/* NEW - Hub Dashboards */}
  <Route path="/admin-hub" element={<AdminHubDashboard />} requiredModules={['admin_hub']} />
  <Route path="/finance-hub" element={<FinanceHubDashboard />} requiredModules={['finance_hub']} />
  <Route path="/order-hub" element={<OrderHubDashboard />} requiredModules={['order_hub']} />
  <Route path="/operations-hub" element={<OperationsHubDashboard />} requiredModules={['operations_hub']} />
  <Route path="/analytics-hub" element={<AnalyticsHubDashboard />} requiredModules={['analytics_hub']} />
  <Route path="/system-hub" element={<SystemHubDashboard />} requiredModules={['system_hub']} />

  {/* NEW - AI & Security */}
  <Route path="/ai-services" element={<AIServices />} requiredModules={['ai_services']} />
  <Route path="/biometric-settings" element={<BiometricSettings />} requiredModules={['biometric_auth']} />
  <Route path="/biometric-setup" element={<BiometricSetupModal />} requiredModules={['biometric_auth']} />
  <Route path="/image-manager" element={<R2ImageManager />} requiredModules={['image_manager']} />
  <Route path="/data-management" element={<DataManagement />} requiredModules={['data_management']} />

  {/* NEW - Customer Portal */}
  <Route path="/customer-portal" element={<CustomerPortal />} />  {/* No auth required - public */}

  {/* NEW - Communication */}
  <Route path="/whatsapp" element={<WhatsAppIntegration />} requiredModules={['whatsapp_integration']} />
  <Route path="/notifications" element={<NotificationCenter />} requiredModules={['notification_center']} />
  <Route path="/payment-reminders" element={<PaymentReminders />} requiredModules={['payment_reminders']} />

  {/* NEW - Exports */}
  <Route path="/export" element={<ExportCenter />} requiredModules={['export_center']} />
  <Route path="/vouchers" element={<VoucherGenerator />} requiredModules={['voucher_generator']} />
</Routes>
```

### Phase 4: Update ProtectedRoute Component

**File:** `frontend/src/auth/ProtectedRoute.js`

**Step 1:** Update to support new modules (no changes needed - already generic)

### Phase 5: Update AuthContext hasModuleAccess Function

**File:** `frontend/src/contexts/AuthContext.js`

**Step 1:** Update `hasModuleAccess` to work with all 27 modules (no changes needed - already checks `allowed_modules` array)

---

## Summary

After implementation, admins will be able to assign any of the 27 modules to individual users via UserManagement page. The permission system will:
1. Check `user.allowed_modules` array
2. Apply module-based access control via `require_module_access()` dependencies
3. Show/hide UI elements based on module permissions
4. Support both individual staff/karigar roles with different module sets
