# NAVRANG JEWELLERY MANAGEMENT SYSTEM
## Complete Project Handoff Documentation

> **Created:** December 27, 2025
> **Branch:** `claude/nj-01HuCkysGV8GwVAyiMHVonmZ`
> **Live URL:** https://nj.zexus.co
> **API URL:** https://api.nj.zexus.co

---

# PART 1: BUSINESS CONTEXT

## What is Navrang?

**Navrang Jewellers** is a traditional gold jewellery shop in **Junagadh, Gujarat, India** that has been operating since **1998**. The business is family-owned, with the father (owner) managing day-to-day operations.

### The Problem We're Solving

The owner has been managing the business using:
1. **Physical order book** - Handwritten orders since 1998
2. **Memory-based tracking** - Remembering customer payments, delivery dates
3. **Manual calculations** - Gold weight × rate + making charges by hand

**This has caused real problems:**
- Customers arrive to find their order not ready (forgotten delivery dates)
- Payment disputes (no proper receipts)
- Lost designs (physical sketches get damaged)
- No way to track which karigar (craftsman) is working on what
- Father can't search past orders quickly

### The Users

| User | Role | Tech Comfort | Primary Device |
|------|------|--------------|----------------|
| Father (Owner) | Admin | Low - Uses Google Voice in Gujarati | Android Phone |
| Staff | Data Entry | Medium | Phone + Desktop |
| Karigars | Craftsmen | Very Low | Feature Phone (future: Android) |

### Language Requirements

- **Primary Language:** Gujarati (ગુજરાતી)
- Father uses **Google Voice Typing** to input Gujarati text
- All customer names, descriptions should support Unicode/Gujarati
- UI labels can be English (staff understands), but data is often Gujarati

---

# PART 2: SYSTEM ARCHITECTURE

## Technology Stack

### Backend
| Component | Technology | Purpose |
|-----------|------------|---------|
| Framework | FastAPI (Python 3.11) | Async REST API |
| Database | MongoDB Atlas | NoSQL document store |
| Cache | Redis Cloud | Session + query caching |
| Storage | Cloudflare R2 | Image storage (vouchers, designs) |
| Scheduler | APScheduler | Background jobs |
| Auth | JWT (PyJWT) | Token-based auth with httpOnly cookies |
| PDF | ReportLab | Voucher/receipt generation |
| Monitoring | Sentry | Error tracking |
| Push | OneSignal | Mobile notifications |

### Frontend
| Component | Technology | Purpose |
|-----------|------------|---------|
| Framework | React 19 | UI framework |
| Styling | Tailwind CSS | Utility-first CSS |
| UI Library | shadcn/ui (62 components) | Radix-based components |
| Forms | React Hook Form + Zod | Form handling + validation |
| Charts | Recharts | Dashboard visualizations |
| Routing | React Router 7 | Client-side routing |
| State | Context API | Auth state management |

### Infrastructure
```
┌─────────────────────────────────────────────────────────────┐
│                      PRODUCTION SETUP                        │
├─────────────────────────────────────────────────────────────┤
│  Frontend: Render.com (Static Site)                          │
│      └─ https://nj.zexus.co                                  │
│                                                              │
│  Backend: Render.com (Web Service)                           │
│      └─ https://api.nj.zexus.co                              │
│                                                              │
│  Database: MongoDB Atlas (M10 Cluster)                       │
│      └─ Production cluster with 3 replicas                   │
│                                                              │
│  Cache: Redis Cloud (30MB)                                   │
│      └─ Session management + query caching                   │
│                                                              │
│  Storage: Cloudflare R2                                      │
│      └─ Voucher images, design photos                        │
└─────────────────────────────────────────────────────────────┘
```

---

# PART 3: PROJECT STRUCTURE

## Directory Layout

```
navrang/
├── backend/
│   ├── app/
│   │   ├── config.py              # Environment configuration
│   │   ├── database.py            # MongoDB connection + indexes
│   │   ├── dependencies.py        # Auth dependencies (get_current_user, require_role)
│   │   │
│   │   ├── models/                # Pydantic data models (13 files)
│   │   │   ├── user.py            # User + roles + permissions
│   │   │   ├── customer.py        # Customer master
│   │   │   ├── supplier.py        # Supplier master
│   │   │   ├── jewellery.py       # Jewellery entries (incoming stock)
│   │   │   ├── settlement.py      # Supplier payments
│   │   │   ├── approval.py        # Approval workflow
│   │   │   ├── installment.py     # Customer payment plans
│   │   │   ├── debit.py           # Customer pending bills
│   │   │   ├── notification.py    # Push notification queue
│   │   │   ├── order.py           # 📦 NEW: Multi-item orders (788 lines)
│   │   │   ├── gold_rate.py       # 📦 NEW: Daily gold rates (158 lines)
│   │   │   └── common.py          # Shared enums/types
│   │   │
│   │   ├── routers/               # API endpoints (23 files, 10,000+ lines)
│   │   │   ├── auth.py            # Login/logout/refresh
│   │   │   ├── users.py           # User CRUD
│   │   │   ├── customers.py       # Customer management
│   │   │   ├── suppliers.py       # Supplier master
│   │   │   ├── jewellery.py       # Jewellery entries
│   │   │   ├── settlements.py     # Supplier settlements
│   │   │   ├── approvals.py       # Approval workflow
│   │   │   ├── debits.py          # Customer debits
│   │   │   ├── installments.py    # Installment plans
│   │   │   ├── ledger.py          # Supplier ledger view
│   │   │   ├── analytics.py       # Dashboard metrics
│   │   │   ├── reports.py         # Report generation
│   │   │   ├── exports.py         # CSV/Excel/PDF exports
│   │   │   ├── notifications.py   # Push notifications
│   │   │   ├── reminders.py       # Payment reminders
│   │   │   ├── files.py           # R2 image handling
│   │   │   ├── modules.py         # Feature toggles
│   │   │   ├── purge.py           # Data cleanup
│   │   │   ├── health.py          # Health checks
│   │   │   ├── core.py            # Root endpoints
│   │   │   ├── orders.py          # 📦 NEW: Order management (1500+ lines)
│   │   │   └── gold_rates.py      # 📦 NEW: Gold rate API (280 lines)
│   │   │
│   │   ├── services/              # Business logic
│   │   │   ├── background_scheduler.py  # APScheduler jobs
│   │   │   ├── cache_service.py         # Redis operations
│   │   │   ├── notification_service.py  # OneSignal push
│   │   │   ├── r2_service.py            # Cloudflare R2
│   │   │   ├── pdf_generator.py         # ReportLab PDFs
│   │   │   └── export_service.py        # Data exports
│   │   │
│   │   └── utils/                 # Utilities
│   │       ├── audit.py           # Audit logging
│   │       ├── security.py        # JWT/password hashing
│   │       ├── datetime_utils.py  # IST timezone helpers
│   │       ├── image_utils.py     # Image processing
│   │       └── pagination.py      # Pagination helpers
│   │
│   ├── server.py                  # FastAPI app entry point
│   ├── create_indexes.py          # Database index creation
│   └── requirements.txt           # Python dependencies
│
├── frontend/
│   └── src/
│       ├── auth/
│       │   ├── Login.js           # Login page
│       │   └── ProtectedRoute.js  # Route protection HOC
│       │
│       ├── contexts/
│       │   └── AuthContext.js     # Auth state management
│       │
│       ├── pages/                 # Page components (16 files)
│       │   ├── Dashboard.js       # Main dashboard
│       │   ├── SupplierMaster.js  # Supplier management
│       │   ├── JewelleryEntry.js  # Entry form
│       │   ├── LedgerView.js      # Transaction ledger
│       │   ├── SettlementForm.js  # Payment form
│       │   ├── CustomerInstallments.js  # Installment plans
│       │   ├── UserManagement.js  # User admin
│       │   ├── NotificationCenter.js  # Notifications
│       │   ├── ReportsPage.js     # Analytics
│       │   ├── DataManagement.js  # Data admin
│       │   ├── R2ImageManager.js  # Image admin
│       │   └── PurgeModule.js     # Data cleanup
│       │
│       ├── components/            # Reusable components
│       │   ├── ui/                # shadcn/ui (62 components)
│       │   ├── dashboard/         # Dashboard widgets
│       │   ├── ledger/            # Ledger components
│       │   └── installments/      # Installment components
│       │
│       └── utils/
│           ├── api.js             # Axios client with interceptors
│           ├── whatsappIntegration.js  # WhatsApp (placeholder)
│           └── voucherGenerator.js     # PDF generation
│
└── docs/                          # Documentation
    ├── COMPLETE_SYSTEM_HANDOFF.md # THIS FILE
    ├── SYSTEM_AUDIT_2025.md       # Detailed audit
    ├── ARCHITECTURE_QUICK_REFERENCE.md  # Quick reference
    ├── ORDER_MANAGER_IMPLEMENTATION_PLAN.md  # Order module plan
    └── ORDER_MODULE_HANDOFF.md    # Order module details
```

---

# PART 4: DATABASE COLLECTIONS

## Collection Overview (18 Total)

| Collection | Purpose | Documents (Est.) |
|------------|---------|------------------|
| `users` | User accounts | ~10 |
| `customers` | Customer master | ~500 |
| `suppliers` | Supplier/vendor master | ~50 |
| `jewellery_entries` | Incoming stock records | ~5,000 |
| `settlements` | Payments to suppliers | ~2,000 |
| `customer_debits` | Pending customer bills | ~200 |
| `installment_plans` | Payment plans | ~100 |
| `installment_schedules` | Auto-generated dues | ~1,000 |
| `installment_payments` | Actual payments | ~500 |
| `payment_reminders` | Notification queue | ~100 |
| `pending_approvals` | Staff entry queue | ~50 |
| `module_settings` | Feature toggles | ~10 |
| `audit_logs` | Action tracking | ~10,000 |
| `sales_entries` | Customer transactions | ~1,000 |
| `gold_rates` | 📦 Daily gold rates | ~365/year |
| `orders` | 📦 Customer orders | ~500 |
| `order_payments` | 📦 Jama Chitti records | ~1,000 |
| `order_reminders` | 📦 Order notifications | ~500 |

## Entity Relationships

```
┌─────────────────────────────────────────────────────────────────────┐
│                        SUPPLIER WORKFLOW                             │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌──────────┐     ┌─────────────────┐     ┌─────────────────┐       │
│  │ SUPPLIER │────→│ JEWELLERY_ENTRY │────→│ PENDING_APPROVAL│       │
│  │          │     │   (items[])     │     │ (if staff)      │       │
│  └──────────┘     └─────────────────┘     └─────────────────┘       │
│       │                   │                                          │
│       │                   ▼                                          │
│       │           ┌─────────────────┐                               │
│       └──────────→│   SETTLEMENT    │ (fine_metal/rate_cut/cash)    │
│                   └─────────────────┘                               │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                        CUSTOMER WORKFLOW                             │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌──────────┐     ┌─────────────────┐     ┌─────────────────┐       │
│  │ CUSTOMER │────→│ CUSTOMER_DEBIT  │────→│ DEBIT_PAYMENTS  │       │
│  │          │     │ (pending bill)  │     │                 │       │
│  └──────────┘     └─────────────────┘     └─────────────────┘       │
│       │                                                              │
│       │           ┌─────────────────┐     ┌─────────────────┐       │
│       └──────────→│ INSTALLMENT_PLAN│────→│ SCHEDULE + PAY  │       │
│                   │ (payment plan)  │     │                 │       │
│                   └─────────────────┘     └─────────────────┘       │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                     📦 ORDER WORKFLOW (NEW)                          │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌──────────┐     ┌─────────────────┐     ┌─────────────────┐       │
│  │ CUSTOMER │────→│     ORDER       │────→│  ORDER_PAYMENT  │       │
│  │          │     │  (items[])      │     │  (Jama Chitti)  │       │
│  └──────────┘     └─────────────────┘     └─────────────────┘       │
│                          │                                           │
│                          ▼                                           │
│  ┌──────────┐     ┌─────────────────┐     ┌─────────────────┐       │
│  │ GOLD_RATE│────→│   OrderItem     │────→│ ORDER_REMINDER  │       │
│  │ (locked) │     │ (per karigar)   │     │                 │       │
│  └──────────┘     └─────────────────┘     └─────────────────┘       │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

---

# PART 5: USER ROLES & PERMISSIONS

## Role Hierarchy

```python
class UserRole(str, Enum):
    ADMIN = "admin"      # Full access to everything
    STAFF = "staff"      # Data entry + limited financial
    KARIGAR = "karigar"  # EXISTS IN CODE BUT NO PORTAL YET!
```

## Permission Matrix

| Feature | Admin | Staff | Karigar |
|---------|-------|-------|---------|
| Dashboard | ✅ Full | ✅ Limited | ❌ None |
| Supplier Master | ✅ CRUD | ✅ View Only | ❌ None |
| Jewellery Entry | ✅ Direct | ⚠️ Needs Approval | ❌ None |
| Settlements | ✅ Direct | ⚠️ Needs Approval | ❌ None |
| Approvals | ✅ Approve/Reject | ❌ None | ❌ None |
| Customer Debits | ✅ Full | ✅ Full | ❌ None |
| Installments | ✅ Full | ✅ Full | ❌ None |
| User Management | ✅ Full | ❌ None | ❌ None |
| Reports | ✅ Full | ✅ View | ❌ None |
| Data Purge | ✅ Full | ❌ None | ❌ None |
| Order Management | ✅ Full | ✅ Create/Edit | ❌ (Future: View assigned) |

## User Model Fields

```python
class User(BaseModel):
    id: str
    username: str                    # Login username
    full_name: str                   # Display name
    role: UserRole                   # admin/staff/karigar
    allowed_modules: List[str]       # Fine-grained permissions
    requires_approval: bool          # If true, entries go to queue
    is_active: bool                  # Account enable/disable
    allowed_login_start: str         # Time restriction (HH:MM)
    allowed_login_end: str           # Time restriction (HH:MM)
    created_at: str
    deleted_at: Optional[str]        # Soft delete
```

## Authentication Flow

```
1. User submits credentials → POST /auth/login
2. Backend validates password (bcrypt hash)
3. Creates JWT token with user data
4. Sets httpOnly cookie (secure, SameSite=Lax)
5. Also returns token in response body (mobile apps)
6. All requests validated by get_current_user dependency
7. Checks: token valid + user exists + is_active + not deleted
```

---

# PART 6: CURRENT MODULES (WHAT EXISTS)

## Module 1: Supplier Management ✅

**Purpose:** Track gold suppliers/vendors

**Features:**
- Supplier master (name, contact, GST, bank details)
- Default wastage percentage per supplier
- Soft delete (can restore)
- Search and filter

**Files:**
- `backend/app/models/supplier.py`
- `backend/app/routers/suppliers.py`
- `frontend/src/pages/SupplierMaster.js`

## Module 2: Jewellery Entry ✅

**Purpose:** Record incoming jewellery from suppliers

**Features:**
- Multi-item entry (items[] array)
- Voucher image upload to R2
- Fine gold vs Gross weight calculation
- Wastage auto-calculation
- Staff entries go to approval queue

**Files:**
- `backend/app/models/jewellery.py`
- `backend/app/routers/jewellery.py`
- `frontend/src/pages/JewelleryEntry.js`

## Module 3: Settlement ✅

**Purpose:** Record payments to suppliers

**Settlement Types:**
1. **Fine Metal** - Paying with gold
2. **Rate Cut** - Market rate settlement
3. **Money** - Cash/bank payment

**Files:**
- `backend/app/models/settlement.py`
- `backend/app/routers/settlements.py`
- `frontend/src/pages/SettlementForm.js`

## Module 4: Ledger View ✅

**Purpose:** Supplier account statement

**Features:**
- Credit (entries) vs Debit (settlements)
- Running balance calculation
- Date range filter
- Export to CSV/PDF

**Files:**
- `backend/app/routers/ledger.py`
- `frontend/src/pages/LedgerView.js`

## Module 5: Customer Management ✅

**Purpose:** Customer database + sales tracking

**Features:**
- Customer master (name, phone, address)
- Sales history
- Outstanding balance
- Quick search

**Files:**
- `backend/app/models/customer.py`
- `backend/app/routers/customers.py`

## Module 6: Customer Debits ✅

**Purpose:** Track pending customer payments

**Features:**
- Record pending bills
- Partial payment tracking
- Due date with overdue status
- Auto-status update via scheduler

**Files:**
- `backend/app/models/debit.py`
- `backend/app/routers/debits.py`

## Module 7: Installment Plans ✅

**Purpose:** Customer payment plans

**Features:**
- Create plan with frequency (weekly/monthly)
- Auto-generate schedule
- Payment recording
- Reminder notifications

**Files:**
- `backend/app/models/installment.py`
- `backend/app/routers/installments.py`
- `frontend/src/pages/CustomerInstallments.js`

## Module 8: Approval System ✅

**Purpose:** Review staff entries before final save

**Flow:**
```
Staff creates entry → pending_approvals collection
Admin reviews → Approve (moves to main) or Reject (deleted)
```

**Files:**
- `backend/app/models/approval.py`
- `backend/app/routers/approvals.py`

## Module 9: Notifications ✅

**Purpose:** Push notifications via OneSignal

**Features:**
- Payment reminder notifications
- Due date alerts
- Manual broadcast option

**Files:**
- `backend/app/services/notification_service.py`
- `backend/app/routers/notifications.py`
- `frontend/src/pages/NotificationCenter.js`

## Module 10: Analytics & Reports ✅

**Purpose:** Business insights

**Features:**
- Dashboard metrics (today's entries, settlements)
- Monthly trends chart
- Supplier-wise breakdown
- Export to Excel/PDF

**Files:**
- `backend/app/routers/analytics.py`
- `backend/app/routers/reports.py`
- `frontend/src/pages/Dashboard.js`
- `frontend/src/pages/ReportsPage.js`

---

# PART 7: ORDER MANAGEMENT MODULE (NEW - PARTIALLY COMPLETE)

## Why This Module is Critical

> **This is the BIGGEST pain point.** The owner has managed orders in a physical book since 1998. Forgotten delivery dates, lost designs, payment disputes - all because there's no digital system.

## What Has Been Built ✅

### Phase 1: Core Models & API ✅

**Files Created:**
```
backend/app/models/order.py        (788 lines)
backend/app/models/gold_rate.py    (158 lines)
backend/app/routers/orders.py      (1500+ lines)
backend/app/routers/gold_rates.py  (280 lines)
```

**Key Features:**
- Multi-item orders (1 voucher = up to 50 items)
- Different purity per item (22K, 18K, 20K)
- Rate locking at order time
- Auto-calculation of totals
- Karigar assignment per item

**API Endpoints (30+):**
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/gold-rates/today` | GET | Get today's gold rate |
| `/api/gold-rates` | POST | Enter daily rate |
| `/api/orders` | POST | Create order |
| `/api/orders` | GET | List with filters |
| `/api/orders/{id}` | GET/PUT/DELETE | Order CRUD |
| `/api/orders/{id}/items` | POST | Add item |
| `/api/orders/{id}/payments` | POST | Record payment |
| `/api/orders/dashboard/summary` | GET | Dashboard stats |
| `/api/order-payments/{id}/pdf` | GET | Generate Jama Chitti |

### Phase 2: Jama Chitti PDF System ✅

**Added to `pdf_generator.py`:**
- Professional payment receipt
- Bilingual header (English + Gujarati: જમા ચીઠ્ઠી)
- Amount in words (Indian format: Lakh, Crore)
- Payment summary with running totals
- Supports gold exchange payments

### Phase 5-7: Backend Scaffolding ✅

**OCR/Scan Endpoints (scaffolded):**
```python
POST /api/orders/scan/upload    # Upload scanned image
POST /api/orders/scan/extract   # OCR processing
POST /api/orders/scan/confirm   # Confirm extracted data
```

**Voice Input Endpoints (scaffolded):**
```python
POST /api/orders/voice/upload     # Upload audio
POST /api/orders/voice/transcribe # Speech-to-text
POST /api/orders/voice/extract    # AI extraction
POST /api/orders/voice/confirm    # Confirm data
```

**Order Reminder Scheduler (implemented):**
```python
# Runs daily at 8 AM IST
- START_PRODUCTION reminder (30 days before delivery)
- DELIVERY_TOMORROW reminder
- LOW_ADVANCE_WARNING (if < 30% paid)
```

## What Remains for Next Agent 🔄

### Phase 3: Order Dashboard + Frontend

**Complexity:** MEDIUM

**Create These Files:**
```
frontend/src/pages/OrderDashboard.js   # Main dashboard
frontend/src/pages/OrderList.js        # List with filters
frontend/src/pages/OrderDetail.js      # Single order view
frontend/src/components/orders/OrderCard.js
frontend/src/components/orders/OrderTimeline.js
```

**Reference Patterns:**
- Copy filter/list pattern from `LedgerView.js`
- Copy card layout from `JewelleryCard.js`
- Copy dashboard widgets from `Dashboard.js`

### Phase 4: Manual Order Form

**Complexity:** MEDIUM

**Create These Files:**
```
frontend/src/pages/OrderForm.js           # Main form
frontend/src/components/orders/OrderItemForm.js   # Repeatable item
frontend/src/components/orders/CustomerQuickCreate.js
frontend/src/components/orders/GoldRateDisplay.js
```

**Form Flow:**
```
Step 1: Customer → Select existing or create new
Step 2: Items → Add 1-50 items with weight/purity
Step 3: Review → Show totals, apply discount
Step 4: Payment → Optional advance
Step 5: Confirm → Generate order number
```

### Phase 5: OCR Integration

**Complexity:** HIGH (API integration needed)

**Options:**
1. **Tesseract OCR** (free, local) - Good for printed text
2. **Google Cloud Vision** (paid) - Better for handwritten Gujarati
3. **Azure Computer Vision** (paid) - Alternative

**Backend work done** - just need to integrate OCR API in scaffolded endpoints.

### Phase 6: WhatsApp Integration

**Complexity:** HIGH (external service needed)

**Recommended Approach:**
- Set up separate Node.js service with whatsapp-web.js
- Expose REST API for Python backend to call
- Or use Green API / Twilio Business API (paid)

**Backend work done** - reminder scheduler creates records, just need to send via WhatsApp.

### Phase 7: Voice Input + AI

**Complexity:** VERY HIGH

**Services Needed:**
- **Whisper API** or Google Speech-to-Text (transcription)
- **Claude/GPT API** (extract structured data from transcript)

**Backend endpoints scaffolded** with AI prompt template ready.

---

# PART 8: KNOWN ISSUES & TECHNICAL DEBT

## Critical Issues

### 1. Karigar Portal Missing ❌
- Role exists in code (`UserRole.KARIGAR`)
- Zero frontend implementation
- No work order management
- No gold issue/return tracking

### 2. Scheduler Duplication ⚠️
- Two files: `background_scheduler.py` and `scheduler_service.py`
- Both update overdue statuses
- Should consolidate into one

### 3. WhatsApp Integration Empty ❌
- File exists: `frontend/src/utils/whatsappIntegration.js`
- Contains only placeholder code
- No actual integration

## Minor Issues

### 4. Inconsistent Error Handling
- Some routers use try/catch
- Others rely on global handler
- Should standardize

### 5. Some Missing Indexes
- New collections have indexes
- Some compound indexes could improve performance

---

# PART 9: BACKGROUND JOBS

## Current Scheduler (APScheduler)

**Location:** `backend/server.py`

| Time | Job | Purpose |
|------|-----|---------|
| 2:00 AM | `update_overdue_statuses` | Mark overdue debits/installments |
| Every 6h | `create_payment_reminders` | Create reminder records |
| Hourly | `send_pending_notifications` | Send via OneSignal (11 AM - 9 PM) |
| 8:00 AM | `process_order_reminders` | 📦 Order delivery reminders |

## Adding New Jobs

```python
# In server.py startup:
scheduler.add_job(
    your_async_function,
    CronTrigger(hour=8, minute=0),  # 8:00 AM
    id="unique_job_id",
    replace_existing=True
)
```

---

# PART 10: ENVIRONMENT VARIABLES

## Backend (.env)

```bash
# Database
MONGO_URL=mongodb+srv://user:pass@cluster.mongodb.net/
DB_NAME=navrang_production

# Authentication
JWT_SECRET_KEY=your-secret-key-here
JWT_ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=30

# Cache
REDIS_URL=redis://user:pass@host:port

# Storage (Cloudflare R2)
R2_ACCOUNT_ID=your-account-id
R2_ACCESS_KEY_ID=your-access-key
R2_SECRET_ACCESS_KEY=your-secret-key
R2_BUCKET_NAME=navrang-images
R2_PUBLIC_URL=https://pub-xxx.r2.dev

# Monitoring
SENTRY_DSN=https://xxx@sentry.io/xxx
ENVIRONMENT=production

# Push Notifications
ONESIGNAL_APP_ID=your-app-id
ONESIGNAL_REST_API_KEY=your-rest-key

# CORS
CORS_ORIGINS=https://nj.zexus.co,https://www.nj.zexus.co

# Future: WhatsApp/AI (Phase 6-7)
# WHATSAPP_API_URL=http://localhost:3001
# OPENAI_API_KEY=sk-...
# GOOGLE_CLOUD_VISION_KEY=...
```

## Frontend (.env)

```bash
REACT_APP_BACKEND_URL=https://api.nj.zexus.co
REACT_APP_ONESIGNAL_APP_ID=your-app-id
```

---

# PART 11: DEPLOYMENT

## Backend Deployment (Render)

```yaml
# render.yaml
services:
  - type: web
    name: navrang-api
    env: python
    buildCommand: pip install -r requirements.txt
    startCommand: uvicorn server:app --host 0.0.0.0 --port $PORT
    envVars:
      - key: MONGO_URL
        sync: false
      # ... other env vars
```

## Frontend Deployment (Render)

```yaml
services:
  - type: web
    name: navrang-frontend
    env: static
    buildCommand: npm install && npm run build
    staticPublishPath: ./build
```

## Database Indexes

Run on deployment or manually:
```bash
python create_indexes.py
```

---

# PART 12: QUICK START FOR NEXT AGENT

## 1. Understand the Context

```
Read these files first:
1. docs/COMPLETE_SYSTEM_HANDOFF.md (this file)
2. docs/ORDER_MODULE_HANDOFF.md (order-specific details)
3. docs/ARCHITECTURE_QUICK_REFERENCE.md (quick patterns)
```

## 2. Check Current State

```bash
git log --oneline -10
git status
git branch -a
```

## 3. Understand the Codebase

```bash
# Backend structure
ls -la backend/app/models/
ls -la backend/app/routers/

# Frontend structure
ls -la frontend/src/pages/
ls -la frontend/src/components/
```

## 4. Test API is Working

```bash
# Health check
curl https://api.nj.zexus.co/health

# Get today's gold rate
curl https://api.nj.zexus.co/api/gold-rates/today
```

## 5. Start with Priority Tasks

### Priority 1: Order Dashboard (Phase 3)
- Create `frontend/src/pages/OrderDashboard.js`
- Add route in `App.js`
- Use existing API: `GET /api/orders/dashboard/summary`

### Priority 2: Order Form (Phase 4)
- Create multi-step form
- Handle inline customer creation
- Lock gold rate on order creation

### Priority 3: Mobile Polish
- Ensure all order screens work on phone
- Father uses Android phone primarily

---

# PART 13: BUSINESS RULES

## Gold Rate Rules

1. **Daily Rate Entry:** Admin enters 24K rate manually each morning
2. **Purity Calculation:**
   - 22K = 24K × 0.9166
   - 20K = 24K × 0.8333
   - 18K = 24K × 0.75
3. **Rate Locking:** When order is created, rate is locked for each item
4. **Different Rates:** Items added at different times can have different rates

## Order Rules

1. **Order Number Format:** `NJ-YYYY-NNNN` (e.g., NJ-2025-0001)
2. **Multi-Item:** One order can have 1-50 items
3. **Item Independence:** Each item has its own purity, weight, rate, karigar
4. **Status Flow:**
   ```
   BOOKED → IN_PROGRESS → READY → DELIVERED
      ↓          ↓
   ON_HOLD    DISPUTE
      ↓
   CANCELLED
   ```

## Payment Rules

1. **Receipt Number Format:** `JC-YYYY-NNNN` (Jama Chitti)
2. **Methods:** Cash, UPI, Bank Transfer, Cheque, Gold Exchange
3. **Gold Exchange:** Record weight, purity, rate used
4. **Low Advance Warning:** Alert if < 30% paid before production

## Reminder Rules

1. **START_PRODUCTION:** 30 days before delivery date
2. **DELIVERY_TOMORROW:** Day before expected delivery
3. **LOW_ADVANCE:** If payment < 30%, remind weekly
4. **Business Hours:** Send only 11 AM - 9 PM IST

---

# PART 14: CONTACT & CONTEXT

## Business

- **Shop:** Navrang Jewellers
- **Location:** Junagadh, Gujarat, India
- **Owner:** Uses Google Voice in Gujarati
- **Operating Since:** 1998

## Technical

- **Repository:** vraj1512/navrang
- **Branch:** `claude/nj-01HuCkysGV8GwVAyiMHVonmZ`
- **Production URL:** https://nj.zexus.co
- **API URL:** https://api.nj.zexus.co

## Goals

1. **Eliminate physical order book** - #1 priority
2. **Support Gujarati input** - Father uses voice typing
3. **Mobile-first design** - Used on phones in shop
4. **Simple interface** - Non-tech-savvy users

---

*Document created by Claude Code Agent*
*Last Updated: December 27, 2025*
