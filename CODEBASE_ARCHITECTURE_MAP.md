# NAVRANG JEWELLERS - COMPLETE CODEBASE ARCHITECTURE MAP
## Live Production Application at nj.zexus.co

**Document Generated:** 2025-11-07  
**Status:** Production App with Active Users  
**Review Scope:** Full Stack Code Review for Security & Performance

---

## 1. PROJECT STRUCTURE & DIRECTORY LAYOUT

```
/home/user/navrang/
├── backend/                          # Python FastAPI Backend
│   ├── server.py                     # MAIN APPLICATION FILE (2,388 lines) ⚡
│   ├── requirements.txt              # Python dependencies
│   ├── create_indexes.py             # MongoDB index creation
│   └── uploads/                      # Local file storage (6 image files)
│
├── frontend/                         # React 19 Frontend Application
│   ├── src/
│   │   ├── App.js                   # Main app routing & OneSignal init
│   │   ├── index.js                 # Entry point
│   │   ├── App.css                  # Global styles
│   │   │
│   │   ├── auth/                    # Authentication Module
│   │   │   ├── Login.js             # Login form & auth
│   │   │   └── ProtectedRoute.js    # Route protection
│   │   │
│   │   ├── pages/                   # Feature Pages (6,194 lines total)
│   │   │   ├── Dashboard.js         # Main dashboard (423 lines)
│   │   │   ├── Module1Dashboard.js  # Module navigation (153 lines)
│   │   │   ├── CustomerInstallments.js    # Payment installments (2,032 lines) 🔥
│   │   │   ├── JewelleryEntry.js          # Jewellery inventory (536 lines)
│   │   │   ├── SupplierMaster.js          # Supplier CRUD (321 lines)
│   │   │   ├── SettlementForm.js          # Payment settlements (351 lines)
│   │   │   ├── LedgerView.js              # Financial ledger (394 lines)
│   │   │   ├── UserManagement.js          # User admin (720 lines) 🔐
│   │   │   ├── DataManagement.js          # Data browser/delete (359 lines)
│   │   │   ├── NotificationCenter.js      # Notifications (670 lines)
│   │   │   └── PurgeModule.js             # Archive accounts (235 lines)
│   │   │
│   │   ├── components/               # Reusable Components
│   │   │   ├── Header.js             # Page header
│   │   │   ├── BottomNavigation.js   # Mobile navigation
│   │   │   ├── DashboardNotifications.js
│   │   │   ├── NotificationSystem.js
│   │   │   ├── Pagination.js         # Pagination controls
│   │   │   ├── ErrorBoundary.js      # Error handling
│   │   │   └── ui/                  # Radix UI Components (50+ components)
│   │   │       ├── button.jsx, card.jsx, input.jsx, dialog.jsx
│   │   │       ├── table.jsx, tabs.jsx, toast.jsx, etc.
│   │   │       └── ... (Complete shadcn/ui library)
│   │   │
│   │   ├── contexts/                 # State Management
│   │   │   └── AuthContext.js        # Authentication state
│   │   │
│   │   ├── hooks/                    # Custom Hooks
│   │   │   └── use-toast.js
│   │   │
│   │   ├── utils/                    # Utility Functions
│   │   │   ├── api.js                # Axios API client & helpers
│   │   │   ├── notificationScheduler.js  # IST timezone reminders
│   │   │   ├── voucherGenerator.js       # Canvas-based receipt generation
│   │   │   ├── whatsappIntegration.js    # WhatsApp share functionality
│   │   │   ├── numberToWords.js          # Currency formatting
│   │   │   ├── notifications.js          # OneSignal integration
│   │   │   └── mobileUtils.js            # Mobile-specific utilities
│   │   │
│   │   └── lib/
│   │       └── utils.js              # Tailwind CSS utilities
│   │
│   ├── public/                       # Static assets
│   │   ├── index.html               # HTML template
│   │   ├── OneSignalSDKWorker.js    # Service worker for push notifications
│   │   ├── manifest.json            # PWA manifest
│   │   ├── favicon.ico
│   │   └── splash/                  # Mobile splash screens (multiple devices)
│   │
│   ├── package.json                 # React dependencies
│   ├── jsconfig.json                # Path aliases (@/*)
│   ├── craco.config.js              # Webpack customization
│   ├── postcss.config.js            # PostCSS config
│   ├── .env.example                 # Environment template
│   ├── components.json              # shadcn/ui registry
│   └── tailwind.config.js           # (if exists)
│
├── Documentation Files
│   ├── API_DOCUMENTATION.md         # API endpoint reference
│   ├── BACKEND_ISSUES.md            # Known issues & fixes
│   ├── COMPLETE_FIX_SUMMARY.md      # Change summary
│   ├── PRODUCTION_HEALTH_CHECK.md   # Health status
│   ├── SECURITY_FIXES_APPLIED.md    # Security patches
│   ├── DEPLOYMENT_GUIDE.md          # Deployment instructions
│   ├── URGENT_DEPLOYMENT_STEPS.md   # Critical deployment
│   ├── ONESIGNAL_SETUP.md           # Push notifications
│   ├── R2_SETUP_GUIDE.md            # Cloudflare R2 storage
│   └── FRONTEND_PAGINATION_GUIDE.md # Pagination patterns
│
├── Test Files
│   ├── backend_test.py              # Backend API tests
│   ├── comprehensive_fixed_test.py  # Comprehensive test suite
│   ├── frontend_approval_test.py    # Frontend approval tests
│   └── create_admin.py              # Admin user creation script
│
├── sql_export/                      # Database backups (if any)
├── .git/                            # Git repository
├── .gitignore                       # Git ignore rules
└── README.md                        # Project readme

```

---

## 2. TECHNOLOGY STACK

### BACKEND - FastAPI + MongoDB
```
Framework:         FastAPI 0.110.1
Language:          Python 3.x
Server:            Uvicorn 0.25.0
Database:          MongoDB (Motor 3.3.1 async driver)
ORM/Schema:        Pydantic 2.11.9
Authentication:    JWT (python-jose 3.5.0, PyJWT 2.10.1)
Password Hashing:  bcrypt 4.1.3 ✅ SECURE
File Storage:      Cloudflare R2 (boto3 1.40.39)
Image Processing:  Pillow 11.3.0
Rate Limiting:     slowapi 0.1.9
Email Validation:  email-validator 2.3.0
Async:             Motor 3.3.1 (MongoDB async)
DateTime:          python-dateutil, pytz
```

**Key Security Features:**
- ✅ Bcrypt password hashing (secure)
- ✅ JWT authentication with HS256
- ✅ Security headers middleware
- ✅ Rate limiting enabled
- ✅ CORS middleware configured
- ✅ File upload validation (magic bytes)

### FRONTEND - React 19 + Tailwind CSS
```
Framework:         React 19.0.0
Routing:           React Router DOM 7.9.4
Build Tool:        Create React App 5.0.1 (with CRACO)
CSS Framework:     Tailwind CSS 3.4.17
UI Components:     Radix UI 1.2.x (complete suite)
Forms:             React Hook Form 7.56.2 + Zod 3.24.4
HTTP Client:       Axios 1.12.2
Toast/Alerts:      Sonner 2.0.3
State:             React Context API
Authentication:    Cookie/Storage based
Image Compression: browser-image-compression 2.0.2
Canvas/Rendering:  Native Canvas API
Notifications:     OneSignal Web SDK
Icons:             Lucide React 0.507.0
Dates:             date-fns 3.6.0
Cookies:           js-cookie 3.0.5
```

**Build Configuration:**
- CRACO for Webpack customization
- PostCSS for CSS processing
- Path aliases configured (@/* → src/*)
- Hot reload disabled in production
- Compression enabled

### INFRASTRUCTURE
```
Hosting:           nj.zexus.co (domain)
File Storage:      Cloudflare R2 (S3-compatible)
Database Host:     MongoDB Atlas (implied)
Push Notifications: OneSignal
API Rate Limiting: slowapi (configurable)
Environment:       .env configuration
```

---

## 3. CORE DATABASE MODELS (MongoDB Collections)

### 3.1 Users Collection
```
{
  "id": "uuid",
  "username": "string",
  "full_name": "string",
  "password": "bcrypt_hash",  // ✅ SECURE
  "role": "admin|staff|karigar",
  "allowed_modules": ["module1", "module2", ...],
  "requires_approval": boolean,
  "created_at": "ISO8601",
  "updated_at": "ISO8601"
}
```
**Endpoints:**
- POST /api/auth/login → Login
- GET /api/users/me → Get current user
- POST /api/users → Create user (admin)
- GET /api/users → List users (paginated)
- DELETE /api/users/{user_id} → Delete user
- POST /api/users/change-password → Change password
- POST /api/users/{user_id}/reset-password → Admin reset
- PUT /api/users/{user_id}/permissions → Update permissions

---

### 3.2 Customers Collection
```
{
  "id": "uuid",
  "name": "string",
  "contact": "phone_number",
  "address": "string",
  "created_at": "ISO8601"
}
```
**Endpoints:**
- POST /api/customers → Create
- GET /api/customers → List (paginated)
- GET /api/customers/{id} → Get one
- PUT /api/customers/{id} → Update
- DELETE /api/customers/{id} → Delete
- GET /api/customers/{id}/balance → Get balance

---

### 3.3 Sales Entries Collection
```
{
  "id": "uuid",
  "customer_id": "uuid",
  "customer_name": "string",
  "amount": "number",
  "sale_date": "ISO8601",
  "description": "string",
  "created_at": "ISO8601"
}
```
**Endpoints:**
- POST /api/sales-entries → Create
- GET /api/customers/{id}/sales → List sales for customer

---

### 3.4 Installment Plans Collection ⚡
```
{
  "id": "uuid",
  "customer_id": "uuid",
  "customer_name": "string",
  "total_amount": "number",
  "paid_amount": "number",
  "remaining_amount": "number",
  "installment_amount": "number",
  "frequency": "monthly|quarterly|yearly",
  "due_day": "number (1-31)",
  "start_date": "ISO8601",
  "status": "active|completed|overdue",
  "created_by": "username",
  "created_at": "ISO8601"
}
```
**Endpoints:**
- POST /api/installment-plans → Create
- GET /api/customers/{id}/installment-plans → List
- GET /api/installment-plans/{id}/schedule → Get schedule
- PUT /api/installment-plans/{id} → Update
- DELETE /api/installment-plans/{id} → Delete

---

### 3.5 Installment Schedules Collection
```
{
  "id": "uuid",
  "plan_id": "uuid",
  "customer_id": "uuid",
  "due_date": "ISO8601",
  "due_amount": "number",
  "paid_amount": "number",
  "status": "pending|partial|paid|overdue",
  "paid_date": "ISO8601",
  "created_at": "ISO8601"
}
```

---

### 3.6 Installment Payments Collection
```
{
  "id": "uuid",
  "plan_id": "uuid",
  "schedule_id": "uuid",
  "customer_id": "uuid",
  "amount": "number",
  "payment_date": "ISO8601",
  "payment_type": "full|partial",
  "notes": "string",
  "created_by": "username",
  "created_at": "ISO8601"
}
```
**Endpoints:**
- POST /api/installment-plans/{id}/payments → Record payment
- GET /api/installment-plans/{id}/payments → List payments
- PUT /api/installment-payments/{id} → Update payment
- DELETE /api/installment-payments/{id} → Delete payment

---

### 3.7 Customer Debits Collection ⚠️ (Known Issue)
```
{
  "id": "uuid",
  "customer_id": "uuid",
  "customer_name": "string",
  "debit_amount": "number",
  "remaining_amount": "number",
  "description": "string",
  "status": "pending|partial|paid|overdue",
  "due_date": "ISO8601",
  "created_by": "username",
  "created_at": "ISO8601",
  "days_overdue": "number"
}
```
**Endpoints (WITH CRITICAL BUG):**
- POST /api/customer-debits → Create ✅
- GET /api/customer-debits → List **❌ 500 ERROR without customer_id**
- GET /api/customer-debits?customer_id=xyz → Get for customer ✅
- POST /api/customer-debits/{id}/payments → Record payment
- GET /api/customer-debits/{id}/payments → List payments
- PUT /api/customer-debits/{id} → Update
- DELETE /api/customer-debits/{id} → Delete

---

### 3.8 Payment Reminders Collection
```
{
  "id": "uuid",
  "customer_id": "uuid",
  "customer_name": "string",
  "reminder_type": "installment|debit",
  "reference_id": "uuid",
  "reminder_date": "ISO8601",
  "status": "pending|sent|paid",
  "created_at": "ISO8601"
}
```

---

### 3.9 Suppliers Collection
```
{
  "id": "uuid",
  "name": "string",
  "contact": "phone_number",
  "created_at": "ISO8601"
}
```
**Endpoints:**
- POST /api/suppliers → Create
- GET /api/suppliers → List (paginated)
- PUT /api/suppliers/{id} → Update
- DELETE /api/suppliers/{id} → Delete

---

### 3.10 Jewellery Entries Collection
```
{
  "id": "uuid",
  "supplier_id": "uuid",
  "supplier_name": "string",
  "items": [
    {
      "purity": "number (percentage)",
      "gross_weight": "number (grams)",
      "net_weight": "number (grams)",
      "wastage_percent": "number",
      "fine_payable": "number (calculated)",
      "extra_charges": "number (rupees)",
      "jewellery_image": "filename (on R2)"
    }
  ],
  "voucher_image": "filename (on R2)",
  "notes": "string",
  "created_by": "username",
  "created_at": "ISO8601"
}
```
**Endpoints:**
- POST /api/upload → Upload image (to R2)
- POST /api/jewellery-entries → Create
- GET /api/jewellery-entries → List (paginated)
- GET /api/jewellery-entries/{id} → Get one
- PUT /api/jewellery-entries/{id} → Update
- DELETE /api/jewellery-entries/{id} → Delete

---

### 3.11 Settlements Collection
```
{
  "id": "uuid",
  "supplier_id": "uuid",
  "supplier_name": "string",
  "total_fine": "number",
  "total_charges": "number",
  "total_settlement": "number",
  "settlement_date": "ISO8601",
  "notes": "string",
  "created_by": "username",
  "created_at": "ISO8601"
}
```
**Endpoints:**
- POST /api/settlements → Create
- GET /api/settlements → List (paginated)
- GET /api/suppliers/{id}/settlements → Get supplier's settlements
- PUT /api/settlements/{id} → Update
- DELETE /api/settlements/{id} → Delete

---

### 3.12 Pending Approvals Collection
```
{
  "id": "uuid",
  "type": "jewellery_entry|...",
  "data": "object (full entry data)",
  "submitted_by": "username",
  "submitted_by_name": "string",
  "status": "pending|approved|rejected",
  "created_at": "ISO8601"
}
```
**Endpoints:**
- POST /api/approvals/submit → Submit for approval
- GET /api/approvals → List pending (admin only)
- POST /api/approvals/{id}/approve → Approve
- POST /api/approvals/{id}/reject → Reject
- GET /api/approvals/count → Get count

---

### 3.13 Ledger Summary
```
Dynamic calculation from:
- Suppliers → Total fine payable
- Settlements → Total settled
- Outstanding → Total remaining
```

---

## 4. CRITICAL API ENDPOINTS

### Authentication Endpoints
```
POST   /api/auth/login              → Login with JWT
GET    /api/users/me                → Get current user
POST   /api/auth/logout             → Logout
```

### User Management (Admin Only)
```
POST   /api/users                   → Create user
GET    /api/users                   → List users (paginated)
DELETE /api/users/{id}              → Delete user
PUT    /api/users/{id}/permissions → Update permissions
GET    /api/users/{id}/permissions → Get permissions
POST   /api/users/change-password   → User change password
POST   /api/users/{id}/reset-password → Admin reset password
```

### Customer Management
```
POST   /api/customers               → Create
GET    /api/customers               → List (paginated)
GET    /api/customers/{id}          → Get one
PUT    /api/customers/{id}          → Update
DELETE /api/customers/{id}          → Delete
GET    /api/customers/{id}/balance  → Get balance
```

### Installment Plans ⚡ CRITICAL
```
POST   /api/installment-plans                → Create plan
GET    /api/customers/{id}/installment-plans → List plans
GET    /api/installment-plans/{id}/schedule  → Get schedule
PUT    /api/installment-plans/{id}           → Update
DELETE /api/installment-plans/{id}           → Delete
POST   /api/installment-plans/{id}/payments  → Record payment
GET    /api/installment-plans/{id}/payments  → List payments
PUT    /api/installment-payments/{id}        → Update payment
DELETE /api/installment-payments/{id}        → Delete payment
```

### Customer Debits ⚠️ HAS BUG
```
POST   /api/customer-debits                   → Create ✅
GET    /api/customer-debits                   → **CRASHES without customer_id** ❌
GET    /api/customer-debits?customer_id=xyz  → Works ✅
POST   /api/customer-debits/{id}/payments    → Record payment
GET    /api/customer-debits/{id}/payments    → List payments
PUT    /api/customer-debits/{id}             → Update
DELETE /api/customer-debits/{id}             → Delete
```

### File Upload (to Cloudflare R2)
```
POST   /api/upload                  → Upload image (10MB max, magic bytes validated)
```

### Jewellery Management
```
POST   /api/jewellery-entries       → Create
GET    /api/jewellery-entries       → List (paginated)
GET    /api/jewellery-entries/{id}  → Get one
PUT    /api/jewellery-entries/{id}  → Update
DELETE /api/jewellery-entries/{id}  → Delete
```

### Settlements
```
POST   /api/settlements             → Create
GET    /api/settlements             → List (paginated)
GET    /api/suppliers/{id}/settlements → Get supplier's settlements
PUT    /api/settlements/{id}        → Update
DELETE /api/settlements/{id}        → Delete
```

### Approvals
```
POST   /api/approvals/submit        → Submit for approval
GET    /api/approvals               → List pending (admin)
POST   /api/approvals/{id}/approve  → Approve
POST   /api/approvals/{id}/reject   → Reject
GET    /api/approvals/count         → Get count
```

### Ledger & Reporting
```
GET    /api/ledger                  → Get ledger summary
GET    /api/suppliers/{id}/ledger   → Get supplier ledger
```

### Module Settings
```
GET    /api/module-settings         → Get settings
POST   /api/module-settings/{module}/toggle → Toggle module access
```

---

## 5. AUTHENTICATION & AUTHORIZATION ARCHITECTURE

### Authentication Flow
```
1. User submits credentials (Login.js)
   ↓
2. Frontend POST to /api/auth/login with username & password
   ↓
3. Backend verifies password using bcrypt (verify_password())
   ↓
4. If valid, generates JWT token with:
   - sub: username
   - role: user role
   - exp: 30 minutes from now
   - iat: issued at timestamp
   ↓
5. Frontend stores token in:
   - localStorage (if "Remember Me" checked) - PERSISTENT
   - sessionStorage (if not) - SESSION ONLY
   ↓
6. Token sent in Authorization header: "Bearer {token}"
   ↓
7. Backend middleware get_current_user() decodes & validates JWT
```

### Role-Based Access Control
```
Roles:
- ADMIN       → Full access to all modules & user management
- STAFF       → Access to supplier & settlement modules
- KARIGAR     → Limited access (only jewellery entry & viewing)

Role Enforcement:
- @require_role([UserRole.ADMIN]) → Admin-only endpoint
- @require_role([UserRole.ADMIN, UserRole.STAFF]) → Admin or Staff
- @Depends(get_current_user) → Any authenticated user

Module Access Control:
- Each user has "allowed_modules" array
- Frontend checks user.allowed_modules before displaying UI
- Backend enforces in endpoint decorators
```

### Password Security
```
✅ SECURE: bcrypt with 12-round hashing (crypto-hardened)
✅ Minimum 8 characters enforced
✅ Temporary passwords generated on first admin creation
✅ Admin can reset user passwords
✅ Users can change their own password with current password verification
```

### JWT Configuration
```
✅ Secret key MUST be set in environment (server fails to start if missing)
✅ Algorithm: HS256
✅ Token expiration: 30 minutes (configurable)
✅ Signed with JWT_SECRET_KEY from environment
```

### Session Management
```
Frontend:
- Token stored in localStorage (if RememberMe) or sessionStorage
- Automatically included in API requests via Authorization header
- On 401 response → Clears tokens and redirects to /login
- Manual logout → Clears tokens and redirects to /login

Backend:
- No session storage (stateless JWT)
- Each request validates JWT signature
- Token expiration checked on each request
- No refresh token mechanism (user must re-login after 30 min)
```

---

## 6. FILE UPLOAD HANDLING

### Upload Flow
```
Frontend (JewelleryEntry.js):
1. User selects image file
   ↓
2. Client-side compression using browser-image-compression:
   - Max size: 1MB
   - Max dimensions: 1920px
   - Quality: 85% (maintains clarity for jewellery photos)
   - Removes EXIF data (privacy)
   ↓
3. POST to /api/upload with multipart/form-data
   ↓
Backend (server.py upload_file):
4. Check file size (10MB limit) ✅
5. Validate file type using magic bytes:
   - JPEG (FF D8 FF)
   - PNG (89 50 4E 47)
   - WebP (52 49 46 46)
   ❌ Reject if not image
   ↓
6. Generate unique filename (UUID-based)
7. Upload to Cloudflare R2 via boto3 S3 client
8. Return public URL
   ↓
Frontend:
9. Store filename in database
10. Display image from R2_PUBLIC_URL/{filename}
```

### File Security
```
✅ Authentication required (must be logged in)
✅ File type validation (magic bytes, not extension)
✅ File size limit (10MB max)
✅ Unique filenames (no directory traversal)
✅ Stored in Cloudflare R2 (not local)
✅ MIME type set on upload

⚠️ Potential Issues:
   - No virus scanning
   - No image metadata validation
   - No access control per file (all R2 files public)
```

---

## 7. PAYMENT PROCESSING & FINANCIAL LOGIC

### Installment Payment Recording
```
Backend Flow (record_installment_payment):

1. Receive payment data:
   - plan_id: Which installment plan
   - schedule_id: Which specific installment
   - amount: Payment amount
   - payment_date: When paid
   - payment_type: full|partial

2. Verify plan exists in database

3. Create payment record:
   - Timestamp payment
   - Link to customer & plan
   - Record username who created it

4. Update installment schedule:
   - Add paid_amount
   - Calculate remaining: due_amount - paid_amount
   - Set status: paid (if fully paid), partial (if partially paid)

5. Update plan totals:
   - Recalculate total paid across all payments
   - Calculate remaining amount

6. Return updated payment record
```

### Customer Debit Management
```
Create Debit:
1. Link to customer
2. Set due date
3. Possible statuses: pending → overdue (if past due_date)

Process Debit Payment:
1. Record payment against debit
2. Update remaining_amount
3. Change status when paid

Auto-Overdue Logic:
- On each GET /api/customer-debits call:
  - Compare due_date to today
  - If past due AND status=pending → Mark as overdue
  - Calculate days_overdue
```

### Ledger Calculation
```
For Each Supplier:
1. Get all jewellery entries
2. Sum total_fine payable = Σ(gross_weight × purity%)
3. Sum total_charges = Σ(extra_charges)
4. Get all settlements for that supplier
5. Calculate outstanding = total - settled_amount

Response includes:
- supplier_name
- total_fine
- total_charges
- total_settlement
- outstanding
```

### Settlement Creation
```
Backend (create_settlement):
1. Get supplier info
2. Calculate totals from jewellery entries
3. Create settlement record with:
   - Supplier ID & name
   - Total fine amount
   - Total charges amount
   - Settlement date
   - Notes/reference
   - Created by username
4. Update ledger view
```

---

## 8. NOTIFICATION & REMINDER SYSTEM

### Push Notifications (OneSignal)
```
Frontend Setup:
- OneSignal App ID from environment variable
- Initializes on app load using OneSignal Web SDK
- Service worker: OneSignalSDKWorker.js
- Graceful fallback if not configured

Integration Points:
- User subscriptions managed by OneSignal
- Payment reminders can trigger push notifications
- No payment reminders sent automatically (manual for now)
```

### Notification Scheduler
```
File: notificationScheduler.js

Key Functions:
1. getISTTime() → Get current time in IST (UTC+5:30)
2. isWithinNotificationWindow() → Check if 11am-8pm IST
3. isToday(date) → Check if date is today
4. isOverdue(date) → Check if date is past
5. formatISTTime(date) → Format date for display

Features:
- IST timezone handling (important for India business)
- Smart notification window (don't spam customers)
- Due/overdue/follow-up date tracking
- Date calculations within 3-day window
```

### WhatsApp Integration
```
File: whatsappIntegration.js

Functions:
1. generateWhatsAppLink() → Create WhatsApp share link
2. shareToWhatsApp() → Open WhatsApp with message
3. downloadVoucherForWhatsApp() → Save receipt image

Business Use:
- Share payment receipts via WhatsApp
- Send payment reminders
- Generate vouchers as images
- No WhatsApp API (uses web link method)
```

### Voucher Generation
```
File: voucherGenerator.js

Features:
1. Canvas-based receipt generation
2. Golden theme styling (matching jewellery business)
3. Receipt details:
   - Company name (NAVRANG JEWELLERS)
   - Payment date & receipt number
   - Customer name
   - Amount received (numbers + words)
   - Balance remaining
   - QR code option

Output:
- Image that can be:
  - Downloaded as PNG
  - Shared via WhatsApp
  - Printed from mobile
```

---

## 9. CRITICAL BUGS & KNOWN ISSUES

### BUG #1: Customer Debits Endpoint 500 Error ⚠️ CRITICAL
```
Endpoint: GET /api/customer-debits (without customer_id parameter)

Issue:
- Returns 500 Internal Server Error
- Happens when customer_id is NOT provided
- Works fine with customer_id parameter

Root Cause:
- Backend code at line 1669-1704 in server.py
- Can fetch with empty query {} but crash occurs
- Likely in data processing loop after paginate_results()

Impact:
- Cannot view all pending bills in Data Management
- Can only view bills for specific customer
- Blocks admin from reviewing/deleting test data

Workaround Applied:
- Removed "Pending Bills" from Data Management collection list
- Frontend only fetches debits with customer_id context
- Admin can still manage debits in CustomerInstallments page

Code Location:
/home/user/navrang/backend/server.py:1669
```

### BUG #2: Pagination Response Handling ⚠️ FIXED
```
Issue:
- Backend returns paginated responses with structure:
  {items: [...], total: N, page: 1, ...}
- Frontend wasn't checking for response.data.items first
- Caused data not to display after refresh

Status: ✅ FIXED in frontend
- DataManagement.js and CustomerInstallments.js updated
- Now properly handles paginated responses
```

### BUG #3: Password Migration ⚠️ ACTION REQUIRED
```
Issue:
- Changed from SHA-256 to bcrypt hashing
- Existing passwords won't work with new bcrypt verification
- Users will get "Invalid credentials" error

Fix Required:
- Admin resets all user passwords OR
- Implement password migration script OR
- Users reset own passwords on login

Deadline: BEFORE DEPLOYMENT
```

---

## 10. SECURITY ANALYSIS

### ✅ SECURE IMPLEMENTATIONS
```
1. Bcrypt Password Hashing
   - 12-round salting (industry standard)
   - Protection against brute force

2. JWT Authentication
   - Signed with secret key
   - Expiration enforced (30 minutes)
   - Claims validation on each request

3. File Upload Validation
   - Magic byte validation (not extension)
   - File size limits (10MB max)
   - Image compression on frontend

4. SQL/NoSQL Injection Prevention
   - Pydantic models validate all inputs
   - MongoDB uses ObjectId for IDs
   - No string concatenation in queries

5. Security Headers Middleware
   - X-Content-Type-Options: nosniff
   - X-Frame-Options: DENY
   - X-XSS-Protection enabled
   - HSTS (max-age: 1 year)
   - Referrer-Policy: strict-origin-when-cross-origin

6. Rate Limiting
   - slowapi configured on app
   - Per-IP rate limiting
   - Prevents brute force attacks
```

### ⚠️ SECURITY CONCERNS
```
1. No HTTPS Enforcement in Code
   - Assuming reverse proxy (nginx) handles SSL
   - Should verify HSTS header: max-age=31536000

2. CORS Configuration
   - Need to verify allowed origins
   - Should be restrictive, not wildcard

3. No API Key Management
   - All endpoints require JWT auth
   - No rate limiting per API key

4. Cloudflare R2 Credentials
   - Stored in environment variables
   - Should be rotated periodically
   - Exposed if .env file leaked

5. JWT Secret Key
   - Must be strong random string (currently enforced)
   - Check if properly rotated
   - Compromised if exposed

6. Database Credentials
   - MongoDB URL in environment
   - Need secure connection (TLS)
   - Atlas likely handles this

7. No Encryption at Rest
   - Database fields stored in plaintext
   - Consider encrypting sensitive fields:
     * Customer contact info
     * Payment amounts (audit trail only)
     * Notes fields

8. Audit Logging
   - No audit trail for deletions
   - No logging of who changed what data
   - PurgeModule can delete data without tracking

9. Admin Password on First Login
   - Temporary password shown in logs
   - Should be rotated immediately
   - No 2FA enabled
```

---

## 11. FRONTEND ARCHITECTURE

### Routing Structure
```
/                           → Dashboard (main)
/login                      → Login page
/dashboard                  → Dashboard (alias for /)
/suppliers                  → Module1Dashboard (navigation)
/supplier-master            → SupplierMaster (CRUD)
/jewellery-entry            → JewelleryEntry (upload + create)
/settlement                 → SettlementForm (settlements)
/ledger                     → LedgerView (ledger view)
/purge                      → PurgeModule (archive)
/user-management            → UserManagement (admin)
/customer-installments      → CustomerInstallments (payments)
/notification-center        → NotificationCenter (notifications)
/data-management            → DataManagement (admin data browser)
```

### State Management
```
Global State:
- AuthContext → User, token, login/logout functions
- useAuth() hook available in all components

Local State:
- React useState() for component-level state
- Form data managed per component
- Pagination state per page

Storage:
- localStorage (persistent across sessions)
- sessionStorage (session-only)
- Automatically cleared on logout

Caching:
- No global caching (fetch on demand)
- Some list pages cache in state between renders
```

### Error Handling
```
Frontend:
1. ErrorBoundary component for React errors
2. Try/catch in all async operations
3. Toast notifications (sonner) for user feedback
4. Specific error messages from backend

API Error Handling:
- 401 Unauthorized → Clear tokens, redirect to login
- 400 Bad Request → Show validation error
- 404 Not Found → Show "not found" message
- 500 Server Error → Show generic error
- Network error → Show connection error
```

### API Client Architecture
```
File: frontend/src/utils/api.js

Features:
1. axios instance with base URL
2. Automatic token injection in headers
3. Token stored in localStorage/sessionStorage
4. Automatic token removal on 401
5. Helper functions: get(), post(), put(), del()
6. Pagination helper: getPaginated(), buildPaginatedUrl()
7. Specific API wrappers for major endpoints

Pattern:
- All requests go through apiCall()
- Token auto-added from storage
- Errors propagated to caller
- 401 errors redirect to login
```

---

## 12. BUILD & DEPLOYMENT CONFIGURATION

### Frontend Build
```
Build Tool:        CRACO (Create React App Config Override)
Command:           npm run build
Output:            frontend/build/ directory
Optimization:      
  - Code splitting via route-based chunks
  - CSS minification (Tailwind)
  - JavaScript minification
  - Image optimization
  - Source map generation
```

### Frontend Deployment
```
Based on public/_redirects file (Netlify/Vercel format):

Step 1: Build
  $ npm run build
  → Creates optimized build/

Step 2: Deploy to hosting
  - Static file hosting (Netlify, Vercel, or CDN)
  - Single page app (SPA) configuration
  - Route all 404s to index.html

Environment Variables:
  - REACT_APP_BACKEND_URL → API endpoint
  - REACT_APP_ONESIGNAL_APP_ID → OneSignal app ID

Current Config:
  - Backend: https://api.nj.zexus.co
  - OneSignal: (set in .env)
```

### Backend Deployment
```
Framework:    FastAPI
Server:       Uvicorn (ASGI)
Workers:      Multiple workers recommended for production

Start Command:
  $ uvicorn backend.server:app --host 0.0.0.0 --port 8000 --workers 4

Environment Variables Required:
  - MONGO_URL → MongoDB connection string
  - DB_NAME → Database name
  - JWT_SECRET_KEY → Secret key (MUST be set!)
  - JWT_ALGORITHM → Default: HS256
  - ACCESS_TOKEN_EXPIRE_MINUTES → Default: 30
  - R2_ACCOUNT_ID → Cloudflare R2 account ID
  - R2_ACCESS_KEY_ID → R2 access key
  - R2_SECRET_ACCESS_KEY → R2 secret key
  - R2_BUCKET_NAME → R2 bucket name
  - R2_PUBLIC_URL → Public R2 URL

Production Considerations:
  - Use reverse proxy (nginx/Apache)
  - Enable SSL/TLS
  - Set CORS properly
  - Configure rate limiting
  - Monitor logs and errors
  - Database backups
  - Disk space for uploads (if used)
```

### Environment Template
```
# .env.example for frontend:
REACT_APP_BACKEND_URL=https://api.nj.zexus.co
REACT_APP_ONESIGNAL_APP_ID=your-onesignal-app-id-here

# Backend environment variables needed:
MONGO_URL=mongodb+srv://...
DB_NAME=navrang_jewellers
JWT_SECRET_KEY=<generate: openssl rand -hex 32>
R2_ACCOUNT_ID=your_account_id
R2_ACCESS_KEY_ID=your_key
R2_SECRET_ACCESS_KEY=your_secret
R2_BUCKET_NAME=navratna-jewellers
R2_PUBLIC_URL=https://your_bucket.your_account.r2.dev
```

---

## 13. PERFORMANCE & OPTIMIZATION

### Frontend
```
Code Splitting:
- Route-based code splitting (lazy loading)
- Large pages loaded on demand:
  * CustomerInstallments.js (2,032 lines)
  * NotificationCenter.js (670 lines)
  * UserManagement.js (720 lines)

Image Optimization:
- Client-side compression before upload
- Max 1MB after compression
- Served from Cloudflare R2 (CDN)

Caching:
- Browser caching of static assets
- Long cache expiration for unchanging assets
- Service worker via OneSignal

CSS:
- Tailwind CSS with tree-shaking
- Only used classes included in bundle
- PostCSS for autoprefixing

Database Queries:
- Pagination enforced (max 100 items per page)
- Indexes on common filters (customer_id, supplier_id, etc.)
```

### Backend
```
Async Operations:
- All database operations are async (Motor)
- Non-blocking I/O for file uploads
- Concurrent request handling

Pagination:
- All list endpoints paginated
- Default 50 items, max 100
- Limits MongoDB cursor size

Indexes:
- create_indexes.py script available
- Recommended indexes on:
  * customers.id
  * suppliers.id
  * customer_debits.customer_id
  * installment_plans.customer_id
  * settlements.supplier_id
  * jewellery_entries.supplier_id

Connection Pooling:
- Motor handles MongoDB connection pooling
- Configured for async operations

Rate Limiting:
- slowapi enabled per IP
- Prevents API abuse
- Configurable limits per endpoint
```

---

## 14. CRITICAL FILES & THEIR PURPOSES

### Backend
```
CRITICAL FILES:
/backend/server.py (2,388 lines)
  ├─ Lines 1-100:        Imports & security setup
  ├─ Lines 101-150:      JWT & password utilities
  ├─ Lines 151-200:      Pagination helper
  ├─ Lines 201-250:      App setup & middleware
  ├─ Lines 251-400:      Data models (Pydantic)
  ├─ Lines 401-800:      Authentication endpoints
  ├─ Lines 801-1200:     User management endpoints
  ├─ Lines 1200-1600:    Customer & sales endpoints
  ├─ Lines 1600-1800:    Installment plan endpoints ⚡
  ├─ Lines 1800-2000:    Customer debit endpoints ⚠️
  ├─ Lines 2000-2100:    File upload endpoints
  ├─ Lines 2100-2300:    Jewellery & settlement endpoints
  └─ Lines 2300-2388:    Ledger & startup/shutdown

/backend/requirements.txt
  - Lists all Python dependencies
  - Important: Includes bcrypt for password hashing

/backend/create_indexes.py
  - Creates MongoDB indexes for performance
  - Should be run before first deployment
```

### Frontend
```
CRITICAL FILES:
/frontend/src/contexts/AuthContext.js
  - User authentication state management
  - Login/logout logic
  - Role-based access checks

/frontend/src/utils/api.js
  - HTTP client configuration
  - Token management
  - API endpoint helpers

/frontend/src/pages/CustomerInstallments.js (2,032 lines)
  - Largest & most complex page
  - Payment recording
  - Installment schedule management
  - Debit payment handling

/frontend/src/pages/JewelleryEntry.js (536 lines)
  - Jewellery inventory management
  - Image upload handling
  - File compression
  - Canvas-based voucher generation

/frontend/src/pages/UserManagement.js (720 lines)
  - User CRUD operations
  - Role assignment
  - Permission management
  - Password reset

/frontend/src/utils/notificationScheduler.js
  - Payment reminder scheduling
  - IST timezone handling
  - Due date tracking

/frontend/src/utils/voucherGenerator.js
  - Receipt generation
  - Canvas rendering
  - Image export for WhatsApp
```

---

## 15. DATA FLOW EXAMPLES

### Example 1: Creating an Installment Plan
```
Frontend (CustomerInstallments.js):
1. User selects customer
2. Fills form: total_amount, installment_amount, frequency, due_day, start_date
3. Submits POST to /api/installment-plans
4. Frontend sends:
   {
     "customer_id": "uuid",
     "total_amount": 50000,
     "installment_amount": 5000,
     "frequency": "monthly",
     "due_day": 5,
     "start_date": "2025-11-07"
   }

Backend (server.py:1327):
1. Validates customer exists
2. Generates installment schedule with generate_installment_schedule()
3. For monthly frequency:
   - Creates schedule items for each month
   - Sets due dates based on due_day
   - Marks status as "pending"
4. Stores plan in installment_plans collection
5. Stores schedule items in installment_schedules collection
6. Returns created plan with schedule

Frontend:
7. Shows success toast
8. Displays plan in list
9. Shows payment schedule to customer
```

### Example 2: Recording a Payment
```
Frontend (CustomerInstallments.js):
1. User clicks "Record Payment" on schedule item
2. Fills form: amount, payment_date, payment_method, notes
3. Submits POST to /api/installment-plans/{id}/payments
4. Frontend sends:
   {
     "plan_id": "uuid",
     "schedule_id": "uuid",
     "amount": 5000,
     "payment_date": "2025-11-10",
     "payment_type": "full",
     "notes": "Paid by cash"
   }

Backend (server.py:1435):
1. Verifies plan exists
2. Creates payment record with timestamp & username
3. Updates schedule item:
   - Sets paid_amount += 5000
   - Calculates remaining
   - Sets status: "paid" (if fully paid), "partial" (if partially)
   - Records paid_date
4. Recalculates plan totals:
   - Sums all payments for plan
   - Calculates remaining_amount
5. Returns updated payment

Frontend:
6. Updates UI with new payment
7. Refreshes schedule status
8. Shows updated balance
9. Option to download receipt
```

### Example 3: Uploading Jewellery Images
```
Frontend (JewelleryEntry.js):
1. User selects image file
2. Client-side compression:
   - Resizes to max 1920px
   - Compresses to 1MB
   - Removes EXIF data
3. Creates FormData with compressed file
4. Submits POST to /api/upload
5. Sends multipart/form-data

Backend (server.py:2020):
1. Reads file content
2. Checks file size (< 10MB) ✅
3. Validates magic bytes:
   - JPEG: FF D8 FF
   - PNG: 89 50 4E 47
   - WebP: 52 49 46 46
4. Generates UUID filename: "550e8400-e29b-41d4-a716-446655440000.jpeg"
5. Uploads to Cloudflare R2 via boto3
6. Returns: {filename, url}

Frontend:
7. Stores filename in form
8. Displays preview to user
9. On submit, saves filename in jewellery_entry
10. Later displays from R2_PUBLIC_URL/filename
```

---

## 16. TESTING & VALIDATION

### Test Files Available
```
/backend_test.py (121,655 bytes)
  - API endpoint tests
  - Database operation tests
  - Authentication tests

/comprehensive_fixed_test.py (25,327 bytes)
  - Fixed test suite
  - Pagination tests
  - Error handling tests

/frontend_approval_test.py (14,128 bytes)
  - Frontend component tests
  - Approval workflow tests

/create_admin.py (4,236 bytes)
  - Script to create admin user
  - Sets initial password
```

---

## SUMMARY TABLE: CRITICAL FUNCTIONS

| Component | File | Lines | Purpose | Status |
|-----------|------|-------|---------|--------|
| Password Hash | server.py | 66 | Hash passwords | ✅ Secure (bcrypt) |
| JWT Create | server.py | 70 | Create tokens | ✅ HS256 |
| JWT Decode | server.py | 82 | Verify tokens | ✅ Validated |
| Get Current User | server.py | 95 | Auth middleware | ✅ Works |
| Paginate Results | server.py | 156 | DB pagination | ✅ Optimized |
| Upload File | server.py | 2020 | File upload | ✅ Validated |
| Record Payment | server.py | 1435 | Payment logic | ✅ Works |
| Get Debits | server.py | 1669 | Debit endpoint | ❌ BUG: 500 error |
| API Client | api.js | - | HTTP client | ✅ Works |
| Auth Context | AuthContext.js | - | Auth state | ✅ Works |
| Voucher Gen | voucherGenerator.js | - | Receipt gen | ✅ Works |
| Notification | notificationScheduler.js | - | Reminders | ✅ IST aware |

---

## DEPLOYMENT CHECKLIST

- [ ] Environment variables configured
- [ ] MongoDB URI correct & accessible
- [ ] R2 credentials valid & tested
- [ ] JWT_SECRET_KEY generated (use: openssl rand -hex 32)
- [ ] HTTPS/SSL configured
- [ ] CORS origins properly restricted
- [ ] Rate limiting tested
- [ ] Admin user created & password changed
- [ ] Database indexes created (run create_indexes.py)
- [ ] Backup strategy implemented
- [ ] Error logging configured
- [ ] Monitoring & alerts set up
- [ ] OneSignal app ID configured (if push notifications needed)
- [ ] Frontend environment variables set

---

## RECOMMENDATIONS FOR CODE REVIEW

### HIGH PRIORITY
1. **Fix customer-debits endpoint** - Currently returns 500 error
2. **Implement proper error handling** for missing R2 credentials
3. **Add password migration** for bcrypt transition
4. **Set up database backups** - No backup mentioned
5. **Configure audit logging** - Track who changed what

### MEDIUM PRIORITY
6. **Add 2FA for admin users** - Currently no MFA
7. **Implement encryption at rest** for sensitive data
8. **Review CORS configuration** - Check if overly permissive
9. **Add API documentation** - Swagger/OpenAPI format
10. **Implement refresh token** - Currently 30-min logout

### LOW PRIORITY
11. **Add more test coverage** - Especially edge cases
12. **Optimize large pages** - CustomerInstallments.js is 2k lines
13. **Add caching strategy** - Redis for frequently accessed data
14. **Implement GraphQL** - Alternative to REST API
15. **Add WebSocket** - Real-time collaboration

