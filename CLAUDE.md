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

## Recent Fixes (2026-01-19)

1. ✅ **Timeout Fix:** Optimized bulk overdue update to filter by query (debits.py)
2. ✅ **Modal Fix:** Added 100ms delay + stopImmediatePropagation (6 files)
3. ✅ **Payment History Fix:** Added payment_method field + graceful error handling
4. ✅ **Voucher Balance Fix:** Fetch fresh data instead of using stale state (CRITICAL FIX #56)

---

## Additional Resources

- **API Documentation:** `/docs` endpoint (FastAPI auto-generated)
- **MongoDB Docs:** https://www.mongodb.com/docs/manual/
- **FastAPI Docs:** https://fastapi.tiangolo.com/
- **React Docs:** https://react.dev/

---

**Last Updated:** 2026-01-19
**Maintained By:** Claude (Anthropic)
