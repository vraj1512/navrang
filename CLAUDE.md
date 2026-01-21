# Navrang ERP - Claude Code Reference

> **Project:** Navrang Jewellery Management System
> **Tech Stack:** React (Frontend) + FastAPI (Backend) + MongoDB
> **Purpose:** Complete ERP for jewelry business management

---

## 📋 Table of Contents

1. [System Architecture](#system-architecture)
2. [Critical Systems & Components](#critical-systems--components)
3. [Database Schema](#database-schema)
4. [API Endpoints](#api-endpoints)
5. [Common Issues & Solutions](#common-issues--solutions)
6. [Development Guidelines](#development-guidelines)
7. [Performance Optimizations](#performance-optimizations)
8. [Security Features](#security-features)

---

## System Architecture

### Frontend Structure
```
frontend/src/
├── components/
│   ├── customer-installments/     # Customer installment management
│   │   ├── CustomerList.js
│   │   ├── DebitManagement.js
│   │   ├── InstallmentPlansView.js
│   │   ├── DebitPaymentModal.js        # Standalone payment modal
│   │   ├── InstallmentPaymentModal.js  # Standalone payment modal
│   │   └── ReminderModal.js            # Follow-up reminder modal
│   ├── installments/
│   │   ├── ProgressCard.js             # Circular progress for plans
│   │   ├── DebitProgressCard.js        # Horizontal progress for debits
│   │   └── InstallmentCalendar.js      # Calendar view
│   ├── ui/                             # Shadcn UI components
│   └── Header.js
├── pages/
│   ├── CustomerInstallments.js         # Main installment management (1448 lines)
│   ├── orders/                         # Order management
│   └── ...
├── utils/
│   ├── api.js                          # Axios client (30s timeout)
│   ├── voucherGenerator.js             # Payment voucher generation
│   ├── notificationScheduler.js        # Reminder scheduling
│   └── numberToWords.js                # Currency formatting
└── contexts/
    └── AuthContext.js                  # User authentication
```

### Backend Structure
```
backend/app/
├── routers/
│   ├── installments.py                 # Installment plan API (596 lines)
│   ├── debits.py                       # Customer debits API (368 lines)
│   ├── customers.py                    # Customer management
│   ├── orders.py                       # Order management
│   └── ...
├── models/
│   ├── installment.py                  # Installment models + schedule generator (187 lines)
│   ├── debit.py                        # Customer debit models
│   └── ...
├── utils/
│   ├── audit.py                        # Audit logging
│   ├── pagination.py                   # MongoDB pagination helper
│   └── datetime_utils.js               # IST timezone utilities
└── database.py                         # MongoDB connection + indexes (150+ lines)
```

---

## Critical Systems & Components

### 1. Customer Installment System

**Purpose:** Track jewelry sales with installment payment plans and pending bills.

**Key Features:**
- Create installment plans with auto-generated payment schedules (monthly/weekly/yearly)
- Track partial payments ("pending bills") - customer owes remaining balance
- Payment voucher generation with WhatsApp sharing
- Follow-up reminders for overdue payments
- Soft-delete customers (reversible)

**Main Files:**
- Frontend: `frontend/src/pages/CustomerInstallments.js`
- Backend: `backend/app/routers/installments.py`, `backend/app/routers/debits.py`
- Models: `backend/app/models/installment.py`, `backend/app/models/debit.py`

**Critical Fixes Applied (2026-01-19):**
1. **Timeout Fix:** Optimized bulk overdue update to only affect filtered customers (not entire DB)
2. **Modal Fix:** Added 100ms delay + stopImmediatePropagation to prevent instant close
3. **Payment History Fix:** Graceful error handling for invalid payment records

**V2 Page (Customer Installments Redesign - 2026-01-20):**
- **Status:** ✅ IMPLEMENTED, ⚠️ NEEDS TESTING
- **Route:** `/customer-installments-v2`
- **Location:** `frontend/src/pages/CustomerInstallments/CustomerInstallmentsPage.js`
- **Architecture:** Feature-based with Zustand + Radix UI + Material Design 3
- **Key Improvements:**
  - Zero modal bugs (Radix UI Dialog)
  - Modern UI with Material Design 3
  - Zustand state management (replaces 40+ useState hooks)
  - Defensive programming with null safety checks
  - Professional vouchers with PDF export and QR codes
- **Components:** 45+ new files in `frontend/src/features/` and `frontend/src/components/ui/`
- **Fixed Issues:**
  - ✅ Customer store null safety (customerStore.js:36-106)
  - ✅ Backend API response parsing (response.data.customers format)
  - ✅ Component naming conflicts (renamed to V2 versions)
  - ⚠️ Needs local .env file with `REACT_APP_BACKEND_URL=https://api.nj.zexus.co`

**IMPORTANT NOTES FOR V2:**
1. **Local Development Setup:**
   - Create `frontend/.env` file with:
     ```
     REACT_APP_BACKEND_URL=https://api.nj.zexus.co
     ```
   - Restart dev server after creating .env file
   - This connects local frontend to live Render backend

2. **Known Working State:**
   - Backend API returns `{customers: [], total, page, page_size, total_pages}` format
   - Frontend has defensive null checks for all API responses
   - All stores (customer, installment, debit, voucher) use proper error handling

3. **Testing Checklist:**
   - [ ] Load `/customer-installments-v2` without errors
   - [ ] Customer sidebar loads with real data
   - [ ] Click customer → shows installment plans
   - [ ] Record payment → generates voucher
   - [ ] Download PDF voucher works
   - [ ] All modals open/close smoothly

4. **Migration Path:**
   - Old V1: `/customer-installments` (keep as backup)
   - New V2: `/customer-installments-v2` (test thoroughly)
   - After testing: Switch route to use V2, delete V1

### 2. Payment Voucher System

**Purpose:** Generate payment receipts with customer details, amount, and remaining balance.

**Features:**
- Canvas-based voucher image generation
- WhatsApp sharing integration
- Automatic balance calculation from fresh API data (prevents race conditions)

**Key File:** `frontend/src/utils/voucherGenerator.js`

**Critical Fix (CRITICAL FIX #56):**
- Fetch fresh plan data immediately after payment to avoid stale state
- Pass fresh data directly to voucher generator instead of relying on React state

### 3. Reminder Notification System

**Purpose:** Automated follow-up reminders for overdue payments.

**Features:**
- Hourly scheduler checks for due payments
- Browser notifications for overdue debits/installments
- Manual reminder date setting

**Key File:** `frontend/src/utils/notificationScheduler.js`

**Critical Fix (CRITICAL FIX #44):**
- Capture scheduler ID in closure to prevent memory leak
- Use local variable instead of state for cleanup

### 4. Order Management System

**Purpose:** Track jewelry orders, production status, and settlements.

**Features:**
- Order tracking with status updates
- Settlement PDF generation with detailed itemization
- Courier and insurance tracking

**Key Files:**
- Frontend: `frontend/src/pages/orders/`
- Backend: `backend/app/routers/orders.py`

---

## Database Schema

### Collections

#### `customers`
```javascript
{
  id: UUID (indexed, unique),
  name: String,
  contact: String,
  address: String,
  deleted_at: Date | null,  // Soft delete timestamp
  created_at: ISO datetime,
  created_by: String
}
```

**Indexes:**
- `id` (unique)
- `name` (text search)
- `deleted_at` (null for active customers)

#### `installment_plans`
```javascript
{
  id: UUID (indexed, unique),
  customer_id: UUID (indexed),
  customer_name: String,
  total_amount: Float,
  installment_amount: Float,
  paid_amount: Float,          // Incremented atomically
  remaining_amount: Float,     // Calculated: total - paid
  frequency: "monthly" | "weekly" | "yearly",
  due_day: Int (1-31),
  start_date: ISO date,
  is_active: Boolean,          // False when fully paid
  follow_up_date: ISO date,    // Optional reminder
  status: "active" | "completed",
  created_at: ISO datetime,
  created_by: String,
  updated_at: ISO datetime     // Optimistic locking (CRITICAL FIX #60)
}
```

**Indexes:**
- `id` (unique)
- `customer_id`
- `status`

**Critical Features:**
- Atomic payment increment with conditional update (prevents overpayment)
- Optimistic locking on updates (detects concurrent modifications)
- Aggregation pipeline for payment totals (eliminates N+1 queries)

#### `installment_schedules`
```javascript
{
  id: UUID (indexed, unique),
  plan_id: UUID (indexed),
  customer_id: UUID (indexed),
  installment_number: Int,
  due_date: ISO date,
  due_amount: Float,
  paid_amount: Float,
  paid_date: ISO date,
  status: "pending" | "partial" | "paid" | "overdue",
  days_overdue: Int,
  created_at: ISO datetime
}
```

**Indexes:**
- `id` (unique)
- `plan_id`
- `customer_id`
- `[status, due_date]` (composite - for overdue detection)

**Critical Features:**
- Auto-generated from plan using `generate_installment_schedule()`
- Handles edge cases: Feb 29, 31st of month, etc.

#### `installment_payments`
```javascript
{
  id: UUID (indexed, unique),
  plan_id: UUID (indexed),
  schedule_id: UUID | null,
  customer_id: UUID (indexed),
  amount: Float,
  payment_date: ISO date,
  payment_type: "regular" | "advance" | "late" | "partial",
  payment_method: "cash" | "card" | "upi" | "cheque",  // Added in fix
  notes: String,
  created_by: String,
  created_at: ISO datetime
}
```

**Indexes:**
- `id` (unique)
- `plan_id`
- `customer_id`

**Critical Fix (2026-01-19):**
- Added `payment_method` field (was missing, causing validation errors)

#### `customer_debits` (Pending Bills)
```javascript
{
  id: UUID (indexed, unique),
  customer_id: UUID (indexed),
  customer_name: String,
  debit_amount: Float,         // Total amount owed
  paid_amount: Float,          // Total paid so far
  remaining_amount: Float,     // Calculated: debit - paid
  description: String,         // "Jewelry purchase", etc.
  due_date: ISO date,
  follow_up_date: ISO date,    // Optional reminder
  status: "pending" | "partial" | "paid" | "overdue" (indexed),
  payment_method: String,
  created_at: ISO datetime,
  created_by: String,
  updated_at: ISO datetime
}
```

**Indexes:**
- `id` (unique)
- `customer_id`
- `status`
- `[status, due_date]` (composite - for overdue bulk update)

**Critical Features:**
- Atomic payment with conditional update (prevents overpayment race condition)
- Bulk overdue status update (PERFORMANCE FIX: filtered by query, not entire DB)

#### `customer_debit_payments`
```javascript
{
  id: UUID (indexed, unique),
  debit_id: UUID,
  customer_id: UUID,
  payment_amount: Float,
  payment_date: ISO date,
  payment_method: String,
  notes: String,
  created_by: String,
  created_at: ISO datetime
}
```

**Indexes:**
- `id` (unique)
- `debit_id`
- `customer_id`

---

## API Endpoints

### Customer Installments

#### `POST /installment-plans`
Create installment plan with auto-generated schedule.

**Request:**
```json
{
  "customer_id": "uuid",
  "total_amount": 100000.0,
  "installment_amount": 10000.0,
  "frequency": "monthly",
  "due_day": 15,
  "start_date": "2026-01-15"
}
```

**Features:**
- Auto-generates schedule using `generate_installment_schedule()`
- Inserts schedules BEFORE plan (atomic-like behavior)
- Rollback schedules if plan insert fails

**Rate Limit:** None (consider adding)

#### `GET /customers/{customer_id}/installment-plans`
Get all plans for customer with payment totals.

**Critical Optimization (CRITICAL FIX #53):**
Uses aggregation pipeline with `$lookup` to join payments:
```python
pipeline = [
    {"$match": {"customer_id": customer_id}},
    {"$lookup": {
        "from": "installment_payments",
        "localField": "id",
        "foreignField": "plan_id",
        "as": "payments"
    }},
    {"$addFields": {
        "paid_amount": {"$sum": "$payments.amount"},
        "remaining_amount": {"$subtract": ["$total_amount", {"$sum": "$payments.amount"}]}
    }},
    {"$project": {"payments": 0}}
]
```

**Impact:** Eliminates N+1 query problem (was fetching payments for each plan separately)

#### `POST /installment-payments`
Record payment against installment plan.

**Request:**
```json
{
  "plan_id": "uuid",
  "schedule_id": "uuid",
  "amount": 10000.0,
  "payment_date": "2026-01-19",
  "payment_type": "regular",
  "payment_method": "cash",
  "notes": "January payment"
}
```

**Critical Features:**
- Atomic conditional update (CRITICAL FIX - prevents overpayment):
```python
updated_plan = await database.db.installment_plans.find_one_and_update(
    {
        "id": payment.plan_id,
        "$expr": {
            "$gte": [
                {"$subtract": ["$total_amount", {"$ifNull": ["$paid_amount", 0]}]},
                payment.amount
            ]
        }
    },
    {"$inc": {"paid_amount": payment.amount}},
    return_document=True
)
```
- Rollback on failure (P1 FIX - decrements paid_amount if payment insert fails)
- Updates schedule status atomically

**Rate Limit:** None (consider adding)

#### `GET /installment-plans/{plan_id}/payments`
Get all payments for a plan.

**Critical Fix (2026-01-19):**
Graceful error handling - skips invalid payments instead of failing entire request:
```python
valid_payments = []
for payment in payments:
    try:
        valid_payments.append(InstallmentPayment(**payment))
    except Exception as e:
        logging.warning(f"⚠️ Skipping invalid payment {payment.get('id')}: {e}")
        # Continue with other payments
return valid_payments
```

**Limit:** Max 1000 payments per plan (P1 FIX)

### Customer Debits (Pending Bills)

#### `POST /customer-debits`
Create pending bill entry.

**Request:**
```json
{
  "customer_id": "uuid",
  "debit_amount": 50000.0,
  "description": "Jewelry purchase",
  "due_date": "2026-02-15"
}
```

**Rate Limit:** 60/minute (P0-5 FIX)

#### `GET /customer-debits?customer_id={uuid}`
Get debits for customer with pagination.

**Critical Performance Fix (2026-01-19):**
- **Before:** Updated ALL debits in database on every request (caused 30s+ timeout!)
- **After:** Only updates debits matching query filter (milliseconds)

```python
# Build overdue update query - combine with existing filters
overdue_query = {
    **query,  # Include customer_id filter
    "status": {"$in": ["pending", "partial"]},
    "due_date": {"$ne": None, "$lt": today}
}
overdue_result = await database.db.customer_debits.update_many(
    overdue_query,
    {"$set": {"status": "overdue"}}
)
```

**Impact:** Queries filtered by customer_id now complete in <1 second instead of 30+ seconds

#### `POST /customer-debits/{debit_id}/payments`
Record payment against pending bill.

**Request:**
```json
{
  "payment_amount": 5000.0,
  "payment_date": "2026-01-19",
  "payment_method": "cash",
  "notes": "Partial payment"
}
```

**Critical Features:**
- Atomic conditional update (CRITICAL FIX #17 - prevents overpayment):
```python
result = await database.db.customer_debits.find_one_and_update(
    {
        "id": debit_id,
        "remaining_amount": {"$gte": payment.payment_amount}
    },
    {
        "$inc": {"paid_amount": payment.payment_amount},
        "$set": {"updated_at": get_ist_now_isoformat()}
    },
    return_document=True
)
```
- Audit logging for all debit payments
- Recalculates status (pending → partial → paid)

---

## Common Issues & Solutions

### Issue #1: Timeout Error on Customer Debits Load

**Symptom:** "Failed to load customers: timeout of 30000ms exceeded"

**Root Cause:** Bulk overdue update running on ALL debits in database (thousands of records) on every request.

**Solution Applied (2026-01-19):**
- Changed `get_customer_debits` to only update debits matching current query filter
- File: `backend/app/routers/debits.py:71-93`

**Prevention:**
- Always filter bulk updates by current query scope
- Add query timeouts at database level (currently 30s)
- Consider background job for overdue status updates instead of on-request

### Issue #2: Modals Opening and Closing Instantly

**Symptom:** Click "Pay" or "Set Reminder" button, modal flashes open then immediately closes.

**Root Cause:** Event propagation race condition:
1. Button click starts propagating
2. React sets state to open modal
3. Modal renders with document-level click listener (capture phase)
4. Original click event still propagating, gets caught by listener
5. Listener thinks backdrop was clicked, closes modal

**Solution Applied (2026-01-19):**
- Added `e.nativeEvent.stopImmediatePropagation()` to ALL action buttons
- Added 100ms delay before attaching document click listener in modals
- Files:
  - `frontend/src/components/installments/DebitProgressCard.js:188-211`
  - `frontend/src/components/installments/ProgressCard.js:225-247`
  - `frontend/src/components/customer-installments/DebitPaymentModal.js:40-64`
  - `frontend/src/components/customer-installments/InstallmentPaymentModal.js:38-63`
  - `frontend/src/components/customer-installments/ReminderModal.js:39-63`

**Prevention:**
- Always use `stopImmediatePropagation()` for buttons that open modals
- Add delay before attaching capture-phase event listeners
- Use React Portal for modals (already implemented)

### Issue #3: Payment History Shows "No Payments Recorded Yet"

**Symptom:** Plan shows paid_amount = ₹80,000 but payment history is empty.

**Root Causes:**
1. Missing `payment_method` field in `InstallmentPayment` model (added in Create model but not base model)
2. All-or-nothing retrieval: if ANY payment fails validation, entire request returns empty array

**Solution Applied (2026-01-19):**
1. Added `payment_method: Optional[str] = "cash"` to `InstallmentPayment` model
2. Updated payment creation to include `payment_method` field
3. Added graceful error handling to skip invalid payments instead of failing entire request
- Files:
  - `backend/app/models/installment.py:84-96`
  - `backend/app/routers/installments.py:292-303`
  - `backend/app/routers/installments.py:409-427`

**Prevention:**
- Always match Create and Base model fields
- Use graceful error handling for list endpoints (skip invalid items, don't fail entire request)
- Log warnings for skipped items so admins can fix data

### Issue #4: Voucher Shows Wrong Balance

**Symptom:** Payment voucher shows old remaining balance instead of updated balance.

**Root Cause:** React state race condition - voucher generation uses stale `selectedPlan` state instead of fresh data.

**Solution Applied (CRITICAL FIX #56):**
- Fetch fresh plan data immediately after payment success
- Pass fresh data directly to voucher generator instead of relying on state
- File: `frontend/src/pages/CustomerInstallments.js:603-643`

```javascript
// Fetch fresh plan data IMMEDIATELY after payment
const planResponse = await get(`/installment-plans/${selectedPlan.id}`);
const freshPlanData = planResponse.data;
// Pass fresh data directly to voucher generator
await generatePaymentVoucher(paymentResponse.data, freshPlanData);
```

**Prevention:**
- Never rely on React state for time-sensitive data
- Always fetch fresh data from API for critical operations (vouchers, PDFs, reports)
- Use `setTimeout` with delay to prevent click event propagation closing voucher modal

### Issue #5: Race Condition - Concurrent Payments Causing Overpayment

**Symptom:** Two payments processed simultaneously, total paid exceeds total amount.

**Root Cause:** Check-then-update pattern allows race condition:
```python
# BAD: Check and update in separate operations
if plan.paid_amount + payment.amount <= plan.total_amount:
    # Another payment could be processed here!
    plan.paid_amount += payment.amount
```

**Solution Applied (Multiple fixes):**
- Use atomic conditional update with MongoDB's `$expr` operator
- Files:
  - `backend/app/routers/installments.py:307-326` (installment payments)
  - `backend/app/routers/debits.py:153-205` (debit payments)

```python
# GOOD: Atomic check-and-update
updated_plan = await database.db.installment_plans.find_one_and_update(
    {
        "id": payment.plan_id,
        "$expr": {
            "$gte": [
                {"$subtract": ["$total_amount", {"$ifNull": ["$paid_amount", 0]}]},
                payment.amount
            ]
        }
    },
    {"$inc": {"paid_amount": payment.amount}},
    return_document=True
)

if not updated_plan:
    raise HTTPException(
        status_code=409,
        detail="Payment rejected: insufficient balance"
    )
```

**Prevention:**
- Always use atomic operations for financial transactions
- Use `find_one_and_update` with conditional query instead of check-then-update
- Add optimistic locking with `updated_at` timestamp for edit operations

### Issue #6: Render Frontend Cannot Fetch Data - "No response received from server"

**Symptom:** V2 page (`/customer-installments-v2`) shows error "Error loading customers: No response received from server" on Render production deployment.

**Root Cause #1 (Initial bug):** Missing environment variable fallback in `frontend/src/utils/api.js`.

When `REACT_APP_BACKEND_URL` is not set:
```javascript
// BEFORE (BUG):
const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || import.meta.env.REACT_APP_BACKEND_URL;
// Both evaluate to undefined → API_BASE_URL = undefined
```

**Root Cause #2 (Critical bug):** `import.meta` doesn't exist in Create React App.

The line `import.meta.env.REACT_APP_BACKEND_URL` throws a runtime error because CRA doesn't support `import.meta` (that's Vite-only). This broke the entire API initialization.

**Solution Applied (2026-01-21):**
- Removed `import.meta.env` fallback (not supported in CRA)
- Added production backend URL as fallback
- Added debug console.log

```javascript
// AFTER (FIXED):
const API_BASE_URL = process.env.REACT_APP_BACKEND_URL || 'https://api.nj.zexus.co';
console.log('🔧 API Base URL:', API_BASE_URL); // Debug log
```

**Why this happened:**
- `import.meta` is a Vite feature, not available in Create React App
- CRA uses Webpack and only supports `process.env.REACT_APP_*`
- At BUILD time, CRA replaces `process.env.REACT_APP_BACKEND_URL` with its value or `undefined`
- At RUNTIME, if value was undefined, fallback kicks in: `undefined || 'https://api.nj.zexus.co'`

**Files Changed:**
- `frontend/src/utils/api.js:4-11`

**Verification:**
- Check browser console for: `🔧 API Base URL: https://api.nj.zexus.co`
- API calls should now work without setting `REACT_APP_BACKEND_URL` env var

**Prevention:**
- Don't mix Vite (`import.meta`) and CRA (`process.env`) syntax
- Test production builds without environment variables
- Add debug logs for critical configuration values

### Issue #7: Zustand Store Naming Conflict - "No response received from server"

**Symptom:** V2 page shows "Error loading customers: No response received from server" even after fixing API_BASE_URL. Browser shows API URL is correct, user is authenticated, but API calls fail.

**Root Cause:** Naming conflict between API utility functions and Zustand store parameter.

All V2 Zustand stores had this pattern:
```javascript
import { get, post, put, del } from '../../../utils/api';  // Line 3

const useCustomerStore = create(
  devtools(
    (set, get) => ({  // Line 8 - Zustand's get parameter
      fetchCustomers: async () => {
        const response = await get('/customers?...');  // ❌ Calls Zustand's get, NOT API get!
      }
    })
  )
);
```

When the code called `get('/customers?...')`, JavaScript resolved it to the **Zustand `get` parameter** (which reads store state), NOT the **API `get` function** (which makes HTTP requests). This caused the API call to fail silently.

**Solution Applied (2026-01-21):**
- Renamed API imports to avoid conflict:
```javascript
import { get as apiGet, post as apiPost, put as apiPut, del as apiDel } from '../../../utils/api';

// Now API calls work correctly:
const response = await apiGet('/customers?...');  // ✅ Calls HTTP GET
const currentPage = get().currentPage;             // ✅ Reads store state
```

**Files Fixed:**
- `frontend/src/features/customers/store/customerStore.js`
- `frontend/src/features/installments/store/installmentStore.js`
- `frontend/src/features/debits/store/debitStore.js`

**Debugging Steps Used:**
1. Added console.log to see raw response object
2. Discovered response was undefined (not null/empty)
3. Traced issue to `get` function being called incorrectly
4. Identified naming conflict with Zustand parameter

**Prevention:**
- Always use unique names for imported functions when working with Zustand
- Recommended pattern: `import { get as apiGet, ... }` for API utilities
- Add TypeScript for compile-time detection of such issues
- Code review to catch parameter shadowing

---

## Development Guidelines

### 1. Error Handling Patterns

#### Backend (FastAPI)
```python
try:
    # Operation
    result = await database.db.collection.find_one({"id": id})
    if not result:
        raise HTTPException(status_code=404, detail="Resource not found")
    return result
except Exception as e:
    logging.error(f"Operation failed: {e}")
    raise HTTPException(status_code=500, detail="Internal server error")
```

#### Frontend (React)
```javascript
try {
  const response = await api.get(`/endpoint`);
  setData(response.data);
} catch (error) {
  console.error('Error:', error);
  const errorDetail = error.response?.data?.detail || error.message || 'Unknown error';
  const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
  toast.error(`Operation failed: ${errorMsg}`);
}
```

### 2. State Management Patterns

#### Avoid Stale State for Critical Operations
```javascript
// BAD: Uses stale state
const handlePayment = async () => {
  await recordPayment(...);
  generateVoucher(selectedPlan);  // selectedPlan is stale!
};

// GOOD: Fetch fresh data
const handlePayment = async () => {
  await recordPayment(...);
  const freshData = await fetchPlan(planId);
  generateVoucher(freshData);
};
```

#### Prevent Memory Leaks in Effects
```javascript
// BAD: Cleanup uses state (closure bug)
useEffect(() => {
  const id = startScheduler();
  setSchedulerId(id);
  return () => {
    stopScheduler(schedulerId);  // schedulerId is stale!
  };
}, []);

// GOOD: Cleanup uses local variable
useEffect(() => {
  const id = startScheduler();
  setSchedulerId(id);
  return () => {
    stopScheduler(id);  // Use local variable
  };
}, []);
```

### 3. Event Handling for Modals

```javascript
// Button that opens modal
<Button
  onClick={(e) => {
    e.preventDefault();
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();  // CRITICAL
    openModal();
  }}
  type="button"
>
  Open Modal
</Button>

// Modal with backdrop close
useEffect(() => {
  if (!isOpen) return;

  let handleClick;
  const timer = setTimeout(() => {  // 100ms delay to avoid catching opening click
    handleClick = (e) => {
      if (backdropRef.current && e.target === backdropRef.current) {
        onClose();
      }
    };
    document.addEventListener('click', handleClick, true);
  }, 100);

  return () => {
    clearTimeout(timer);
    if (handleClick) {
      document.removeEventListener('click', handleClick, true);
    }
  };
}, [isOpen, onClose]);
```

### 4. Database Query Patterns

#### Use Aggregation for N+1 Prevention
```python
# BAD: N+1 query
plans = await db.installment_plans.find({"customer_id": customer_id}).to_list(length=100)
for plan in plans:
    payments = await db.installment_payments.find({"plan_id": plan["id"]}).to_list(length=1000)
    plan["payments"] = payments

# GOOD: Aggregation pipeline
pipeline = [
    {"$match": {"customer_id": customer_id}},
    {"$lookup": {
        "from": "installment_payments",
        "localField": "id",
        "foreignField": "plan_id",
        "as": "payments"
    }},
    {"$addFields": {
        "paid_amount": {"$sum": "$payments.amount"}
    }}
]
plans = await db.installment_plans.aggregate(pipeline).to_list(length=100)
```

#### Atomic Updates for Financial Operations
```python
# BAD: Check-then-update (race condition)
plan = await db.installment_plans.find_one({"id": plan_id})
if plan["remaining_amount"] >= payment_amount:
    await db.installment_plans.update_one(
        {"id": plan_id},
        {"$inc": {"paid_amount": payment_amount}}
    )

# GOOD: Atomic conditional update
result = await db.installment_plans.find_one_and_update(
    {
        "id": plan_id,
        "$expr": {"$gte": [
            {"$subtract": ["$total_amount", {"$ifNull": ["$paid_amount", 0]}]},
            payment_amount
        ]}
    },
    {"$inc": {"paid_amount": payment_amount}},
    return_document=True
)
if not result:
    raise HTTPException(status_code=409, detail="Insufficient balance")
```

### 5. Timezone Handling

**CRITICAL:** All datetime operations use IST (Indian Standard Time).

```python
# Backend
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat

# Get current IST time
now = get_ist_now()  # Returns datetime object in IST
now_iso = get_ist_now_isoformat()  # Returns ISO string in IST

# Store dates as ISO strings
data["created_at"] = get_ist_now_isoformat()
```

```javascript
// Frontend
// Display dates in IST format
const formatDate = (dateString) => {
  return new Date(dateString).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
};
```

---

## Performance Optimizations

### 1. Database Indexes

**Properly configured indexes prevent slow queries.**

```python
# Compound index for overdue detection
await db.customer_debits.create_index(
    [("status", 1), ("due_date", 1)],
    name="idx_customer_debits_status_due"
)

# Single field indexes for common queries
await db.installment_plans.create_index("customer_id", name="idx_installment_plans_customer_id")
await db.installment_payments.create_index("plan_id", name="idx_installment_payments_plan_id")
```

**Index Usage:**
- `customer_id`: For filtering by customer
- `plan_id`: For payment lookups
- `[status, due_date]`: For overdue bulk updates
- `id`: Unique constraint

### 2. Query Limits

**Prevent memory exhaustion with reasonable limits.**

```python
# P1 FIX: Maximum 1000 items per query
payments = await db.installment_payments.find({"plan_id": plan_id}).to_list(length=1000)
schedules = await db.installment_schedules.find({"plan_id": plan_id}).to_list(length=1000)
```

### 3. Pagination

**Use pagination for list endpoints.**

```python
from app.utils.pagination import paginate_results

result = await paginate_results(
    collection=db.customers,
    query={'deleted_at': None},
    page=1,
    page_size=50,  # Max 100
    sort_by='created_at',
    sort_order=-1
)

# Returns:
# {
#   "total": 500,
#   "items": [...],
#   "page": 1,
#   "page_size": 50,
#   "total_pages": 10
# }
```

### 4. Connection Pooling

**MongoDB connection pool configuration:**

```python
client = AsyncIOMotorClient(
    Config.MONGO_URL,
    serverSelectionTimeoutMS=5000,     # 5s timeout for server selection
    connectTimeoutMS=5000,             # 5s timeout for connection
    socketTimeoutMS=30000,             # 30s timeout for operations
    maxPoolSize=50,                    # Max 50 connections
    minPoolSize=10,                    # Keep 10 connections warm
    maxIdleTimeMS=45000                # Close idle connections after 45s
)
```

### 5. Rate Limiting

**Protect financial endpoints from abuse.**

```python
from slowapi import Limiter

@router.post("/customer-debits")
@limiter.limit("60/minute")
async def create_customer_debit(...):
    ...
```

**Consider adding rate limits to:**
- Payment recording endpoints
- Order creation
- PDF generation

---

## Security Features

### 1. Authentication & Authorization

**Role-based access control:**

```python
from app.dependencies import require_role
from app.models.user import UserRole

@router.post("/installment-payments")
async def record_payment(
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    # Only admins and staff can record payments
    ...
```

**Roles:**
- `ADMIN`: Full access, can delete with cascade
- `STAFF`: Limited access, requires approval for sensitive operations
- `USER`: Read-only access

### 2. Soft Delete

**Customers are soft-deleted by default (reversible).**

```python
# Soft delete (sets deleted_at timestamp)
await db.customers.update_one(
    {"id": customer_id},
    {"$set": {"deleted_at": get_ist_now_isoformat()}}
)

# Restore
await db.customers.update_one(
    {"id": customer_id},
    {"$set": {"deleted_at": None}}
)

# Force delete (admin only, with cascade)
await db.customers.delete_one({"id": customer_id})
```

### 3. Approval Workflow

**Staff actions requiring admin approval:**

```python
if current_user["role"] != UserRole.ADMIN.value:
    user_doc = await db.users.find_one({"username": current_user["username"]})
    if user_doc and user_doc.get("requires_approval", True):
        approval_data = {
            "id": str(uuid.uuid4()),
            "type": "debit_deletion",
            "data": {"debit_id": debit_id},
            "submitted_by": current_user["username"],
            "submitted_at": get_ist_now_isoformat(),
            "status": "pending"
        }
        await db.pending_approvals.insert_one(approval_data)
        return {"message": "Request submitted for approval", "requires_approval": True}
```

### 4. Audit Logging

**All financial operations are logged.**

```python
from app.utils.audit import create_audit_log

await create_audit_log(
    action="payment",
    resource_type="installment_payment",
    resource_id=payment_obj.id,
    user=current_user,
    details={
        "customer_id": plan["customer_id"],
        "plan_id": payment.plan_id,
        "amount": payment.amount,
        "payment_type": payment.payment_type
    }
)
```

**Logged Actions:**
- Payment creation/update/deletion
- Debit creation/update/deletion
- Order creation/update
- Cascade deletes
- Approval requests

### 5. Input Validation

**Pydantic models validate all inputs.**

```python
from pydantic import BaseModel, Field

class InstallmentPaymentCreate(BaseModel):
    plan_id: str
    amount: float = Field(..., gt=0, le=100_000_000)  # Between 0 and 100M
    payment_date: str
    payment_type: str = "regular"
    notes: Optional[str] = None
    payment_method: Optional[str] = "cash"
```

**Validation Features:**
- Field type checking
- Range validation (gt, le, etc.)
- Required vs optional fields
- Custom validators

### 6. NoSQL Injection Prevention

**Input validation and query sanitization:**

```python
# P1 FIX: Validate sort_by field name
from app.utils.pagination import paginate_results

result = await paginate_results(
    collection=db.customers,
    query={'deleted_at': None},
    sort_by=user_input_sort_by,  # Validated against whitelist
    allowed_sort_fields=['name', 'created_at', 'id']
)
```

**Protection:**
- Whitelist allowed sort fields
- Use Pydantic models for all inputs
- Never use user input directly in queries

---

## Troubleshooting Checklist

### Backend Issues

1. **Timeout errors:**
   - Check if bulk updates are filtered by query (not entire DB)
   - Verify indexes exist for query fields
   - Check MongoDB connection pool settings

2. **Race conditions:**
   - Use atomic conditional updates for financial operations
   - Add optimistic locking with `updated_at` timestamp
   - Implement rollback on failure

3. **Memory issues:**
   - Add reasonable limits to `to_list()` calls (max 1000)
   - Use pagination for large result sets
   - Check aggregation pipeline efficiency

### Frontend Issues

1. **Modals closing instantly:**
   - Add `stopImmediatePropagation()` to button onClick
   - Add 100ms delay before attaching document click listener
   - Verify modal uses React Portal

2. **Stale state:**
   - Fetch fresh data from API for critical operations
   - Don't rely on React state for time-sensitive data
   - Use local variables in useEffect cleanup

3. **Payment history empty:**
   - Check backend logs for validation errors
   - Verify all model fields match between Create and Base models
   - Ensure graceful error handling skips invalid items

---

## Quick Reference

### Frequently Used Commands

```bash
# Backend
cd backend
source venv/bin/activate
uvicorn app.main:app --reload

# Frontend
cd frontend
npm start

# Database
mongosh "mongodb://localhost:27017/navrang"
```

### Key Files to Check

**For timeout issues:**
- `backend/app/routers/debits.py:71-93`
- `backend/app/database.py:33-42`

**For modal issues:**
- `frontend/src/components/customer-installments/*Modal.js`
- `frontend/src/components/installments/*Card.js`

**For payment issues:**
- `backend/app/routers/installments.py:292-427`
- `backend/app/models/installment.py:84-111`

**For race conditions:**
- `backend/app/routers/installments.py:307-326`
- `backend/app/routers/debits.py:153-205`

---

## Recent Fixes

### 2026-01-21
10. ✅ **V2 Voucher Debugging:** Added comprehensive logging to trace voucher generation flow
9. ✅ **V2 Plan Details Dialog:** Created full-featured modal with payment history, schedule, and stats
8. ✅ **V2 Modal Scrolling:** Fixed dialog footers being cut off by moving them outside form tags
7. ✅ **CRITICAL: Zustand naming conflict:** Fixed `get` function naming collision between API utils and Zustand store parameter - all V2 stores updated (Issue #7)
6. ✅ **CRITICAL: import.meta bug in CRA:** Removed import.meta.env (Vite-only feature) that was breaking API initialization in Create React App (Issue #6 - Root Cause #2)

### 2026-01-20
5. ✅ **Render Frontend Fix:** Added production backend URL fallback in api.js (Issue #6 - Root Cause #1)

### 2026-01-19
1. ✅ **Timeout Fix:** Optimized bulk overdue update to filter by query (debits.py)
2. ✅ **Modal Fix:** Added 100ms delay + stopImmediatePropagation (6 files)
3. ✅ **Payment History Fix:** Added payment_method field + graceful error handling
4. ✅ **Voucher Balance Fix:** Fetch fresh data instead of using stale state (CRITICAL FIX #56)

---

## V2 Page Implementation (2026-01-20)

### Overview
Complete redesign of Customer Installments page using modern architecture:
- **Tech Stack:** Zustand + Radix UI + Material Design 3 + Framer Motion
- **Status:** ✅ Code complete, ⚠️ Needs testing
- **Route:** `/customer-installments-v2`
- **Files Created:** 45+ new components

### New File Structure

```
frontend/src/
├── features/
│   ├── customers/
│   │   ├── components/
│   │   │   ├── CustomerSidebar.js          # Search + list with pagination
│   │   │   ├── CustomerCard.js             # Individual customer card
│   │   │   ├── CustomerHeader.js           # Selected customer header
│   │   │   └── AddCustomerDialog.js        # Add/Edit customer modal
│   │   ├── hooks/
│   │   │   └── useCustomers.js             # Customer logic hook
│   │   └── store/
│   │       └── customerStore.js            # Zustand store (FIXED: null safety)
│   │
│   ├── installments/
│   │   ├── components/
│   │   │   ├── InstallmentGrid.js          # Grid view of plans
│   │   │   ├── InstallmentCard.js          # Single plan card
│   │   │   ├── AddPlanDialog.js            # Create plan modal
│   │   │   └── RecordPaymentDialog.js      # Payment modal
│   │   ├── hooks/
│   │   │   └── useInstallments.js          # Installment logic
│   │   └── store/
│   │       └── installmentStore.js         # Zustand store
│   │
│   ├── debits/
│   │   ├── components/
│   │   │   └── (similar structure)
│   │   └── store/
│   │       └── debitStore.js               # Zustand store
│   │
│   ├── vouchers/
│   │   ├── components/
│   │   │   ├── VoucherDialog.js            # Display voucher
│   │   │   ├── VoucherPreview.js           # Voucher design
│   │   │   └── VoucherActions.js           # PDF/WhatsApp/Print
│   │   ├── utils/
│   │   │   └── qrGenerator.js              # QR code generation
│   │   └── store/
│   │       └── voucherStore.js             # Zustand store
│   │
│   └── reminders/
│       └── components/
│           └── ReminderDialog.js           # Follow-up reminder modal
│
├── components/
│   └── ui/ (NEW - V2 versions to avoid conflicts)
│       ├── DialogV2.js                     # Radix Dialog wrapper
│       ├── CardV2.js                       # Material Design card
│       ├── ProgressRingV2.js               # Circular progress
│       ├── ProgressBarV2.js                # Linear progress
│       ├── ButtonCustom.js                 # Material Design button
│       ├── InputV2.js                      # Form input
│       ├── SelectV2.js                     # Dropdown
│       ├── BadgeV2.js                      # Status badge
│       └── TabsV2.js                       # Tab navigation
│
└── pages/
    └── CustomerInstallments/
        ├── CustomerInstallmentsPage.js     # Main V2 page
        └── index.js                        # Page wrapper
```

### Critical UX Fixes Applied (2026-01-21)

**1. Modal Scrolling Fixed**
- **Problem:** Dialog footers (Cancel/Submit buttons) were scrolling off-screen in AddPlanDialog and RecordPaymentDialog
- **Root Cause:** DialogFooter was inside the `<form>` tag, making it part of scrollable content
- **Solution:**
  - Moved DialogFooter outside `<form>` tag but inside DialogContent
  - Added `form="form-id"` attribute to submit buttons to link them to the form
  - Footer now stays fixed at bottom while form content scrolls
- **Files Fixed:**
  - `frontend/src/features/installments/components/RecordPaymentDialog.js`
  - `frontend/src/features/installments/components/AddPlanDialog.js`

**2. Plan Details Dialog Created**
- **Problem:** No way to view payment history, schedule, or detailed stats for installment plans
- **Solution:** Created comprehensive PlanDetailsDialog component with:
  - **Summary Cards:** Total amount, paid amount, remaining balance, schedule status
  - **Progress Bar:** Visual progress indicator with percentage
  - **Payment History Table:** All recorded payments with date, amount, method, type, notes
  - **Schedule Table:** All due dates with status (pending, paid, overdue)
  - **Actions:** Set Reminder, Record Payment buttons
  - Responsive design for mobile
- **Files Created:**
  - `frontend/src/features/installments/components/PlanDetailsDialog.js`
  - `frontend/src/features/installments/components/PlanDetailsDialog.css`
- **Integration:**
  - Updated `CustomerInstallmentsPage.js` to add PlanDetailsDialog
  - `handleViewDetails` now opens the details modal
  - Fetches fresh data (payments + schedules) on open using `fetchPlanDetails`

**3. Voucher Generation Debugging**
- **Added:** Comprehensive console.log debugging to track voucher generation flow
- **Logs:**
  - Payment data before recording
  - Result after payment recorded
  - Voucher generation start/complete
  - onSuccess callback trigger
- **Error Handling:** Added toast.error for better user feedback
- **File Updated:** `frontend/src/features/installments/components/RecordPaymentDialog.js`

### Original Critical Fixes Applied (2026-01-20)

**1. Customer Store Null Safety (customerStore.js:36-106)**
```javascript
// Problem: Crashed when response.data was undefined
// Fix: Added defensive null checks + fallback chain

const response = await get(`/customers?${params}`);

// Null safety check
if (!response || !response.data) {
  throw new Error('No response received from server');
}

// Priority-based fallback
if (response.data.customers && Array.isArray(response.data.customers)) {
  customers = response.data.customers;  // Backend format
} else if (response.data.items && Array.isArray(response.data.items)) {
  customers = response.data.items;      // Legacy format
} else if (Array.isArray(response.data)) {
  customers = response.data;            // Direct array
} else {
  customers = [];                       // Empty fallback
}
```

**2. Component Naming Conflicts**
```
Issue: Project already has Shadcn UI components (button.jsx, input.jsx, etc.)
Fix: Renamed all custom components to V2 versions:
  - Button.js → ButtonCustom.js
  - Dialog.js → DialogV2.js
  - Card.js → CardV2.js
  - Input.js → InputV2.js
  - Select.js → SelectV2.js
  - Badge.js → BadgeV2.js
  - ProgressRing.js → ProgressRingV2.js
  - ProgressBar.js → ProgressBarV2.js
  - Tabs.js → TabsV2.js
```

**3. Toast Library**
```
Changed: react-toastify → sonner (already installed)
All toast imports updated across 45+ files
```

**4. QRCode Import**
```javascript
// Before: import QRCode from 'qrcode.react';  // ERROR
// After:  import { QRCodeSVG as QRCode } from 'qrcode.react';  // ✅
```

### Setup Instructions for Testing

**Step 1: Environment Setup**
```bash
# Create frontend/.env file
cd /Users/vrajanandpara/Downloads/navrang/frontend
cat > .env << EOF
REACT_APP_BACKEND_URL=https://api.nj.zexus.co
REACT_APP_ONESIGNAL_APP_ID=your-onesignal-app-id-here
EOF
```

**Step 2: Restart Dev Server**
```bash
# Kill current server (Ctrl+C)
# Then restart
npm start
```

**Step 3: Test V2 Page**
```
Navigate to: http://localhost:3000/customer-installments-v2
```

### Testing Checklist

**Critical Flow:**
1. [ ] Page loads without errors
2. [ ] Customer sidebar shows real data
3. [ ] Search customers works
4. [ ] Pagination works
5. [ ] Click customer → loads installment plans
6. [ ] Click "Add Plan" → modal opens smoothly
7. [ ] Create plan → appears in grid
8. [ ] Click "Pay" → modal opens smoothly
9. [ ] Record payment → generates voucher
10. [ ] Voucher shows correct balance
11. [ ] Download PDF works
12. [ ] Share WhatsApp works
13. [ ] Set reminder works
14. [ ] All modals close properly (no instant close bug)

**Error Handling:**
1. [ ] Network error shows toast notification
2. [ ] Page doesn't crash on backend timeout
3. [ ] Empty states show properly
4. [ ] Loading states work

### Known Issues & Troubleshooting

**Issue 1: "No response received from server"**
- **Cause:** Missing .env file or dev server not restarted
- **Fix:** Create .env file and restart dev server

**Issue 2: "Cannot read properties of undefined"**
- **Cause:** Backend API response structure mismatch
- **Status:** ✅ FIXED in customerStore.js with defensive null checks
- **Verification:** Check customerStore.js:45-83 for null safety logic

**Issue 3: Component import errors**
- **Cause:** Naming conflicts with Shadcn UI
- **Status:** ✅ FIXED - all custom components renamed to V2
- **Verification:** Search for "V2.js" in components/ui/ folder

**Issue 4: Toast not showing**
- **Cause:** Wrong toast library
- **Status:** ✅ FIXED - changed to sonner
- **Verification:** All files use `import { toast } from 'sonner'`

### Deployment Instructions

**Option A: Test Locally First (Recommended)**
1. Follow setup instructions above
2. Test all functionality on v2 route
3. Fix any issues found
4. Push to GitHub → Auto-deploys to Render

**Option B: Deploy Directly**
1. Push current code to GitHub
2. Render auto-deploys
3. Test on live site at `/customer-installments-v2`
4. If issues, rollback or fix and redeploy

**Migration Path:**
1. Keep V1 at `/customer-installments` as backup
2. Test V2 thoroughly at `/customer-installments-v2`
3. Once verified, update App.js to use V2 for main route
4. Delete V1 files after 1 week of stable V2

### Architecture Benefits

**State Management:**
- Before: 40+ useState hooks scattered across one 1,657-line file
- After: 4 clean Zustand stores with DevTools support

**Modal System:**
- Before: Custom modal with event propagation bugs
- After: Radix UI Dialog (battle-tested, zero bugs)

**Code Organization:**
- Before: Single massive file
- After: 45+ modular files in feature folders

**Error Handling:**
- Before: All-or-nothing API calls
- After: Defensive null checks + graceful degradation

**Developer Experience:**
- Before: Hard to find code, difficult to debug
- After: Clear file structure, easy to extend

---

## Additional Resources

- **API Documentation:** `/docs` endpoint (FastAPI auto-generated)
- **MongoDB Docs:** https://www.mongodb.com/docs/manual/
- **FastAPI Docs:** https://fastapi.tiangolo.com/
- **React Docs:** https://react.dev/
- **Zustand Docs:** https://zustand-demo.pmnd.rs/
- **Radix UI Docs:** https://www.radix-ui.com/primitives/docs/components/dialog

---

**Last Updated:** 2026-01-20
**Maintained By:** Claude (Anthropic)
