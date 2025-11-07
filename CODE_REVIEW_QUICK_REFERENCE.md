# NAVRANG JEWELLERS - QUICK REFERENCE GUIDE
## Code Review Navigation Map

---

## CRITICAL FILES AT A GLANCE

### Backend (Python FastAPI)
```
/home/user/navrang/backend/server.py (2,388 lines)
├─ Lines 1-50        → Imports & configuration
├─ Lines 51-150      → Authentication utilities (JWT, passwords)
├─ Lines 151-200     → Pagination helper
├─ Lines 201-250     → App setup & middleware & security headers
├─ Lines 251-400     → Pydantic data models
├─ Lines 401-800     → Authentication endpoints & user management
├─ Lines 800-1200    → User permissions & role management
├─ Lines 1200-1600   → Customer & sales management endpoints
├─ Lines 1600-1800   → Installment plans & scheduling ⚡
├─ Lines 1800-2000   → Customer debits ⚠️ (HAS BUG HERE)
├─ Lines 2000-2100   → File upload endpoint (R2 storage)
├─ Lines 2100-2300   → Jewellery entries & settlements
└─ Lines 2300-2388   → Ledger & startup/shutdown events

/home/user/navrang/backend/requirements.txt
└─ Python dependencies (critical: bcrypt, motor, fastapi)

/home/user/navrang/backend/create_indexes.py
└─ MongoDB index creation script (MUST RUN BEFORE PRODUCTION)
```

### Frontend (React 19)

**Main Application:**
```
/home/user/navrang/frontend/src/App.js (main router setup)
/home/user/navrang/frontend/src/index.js (entry point)
/home/user/navrang/frontend/package.json (dependencies)
```

**Authentication (CRITICAL):**
```
/home/user/navrang/frontend/src/auth/Login.js
├─ Login form
├─ "Remember Me" functionality
└─ Form validation

/home/user/navrang/frontend/src/auth/ProtectedRoute.js
└─ Route protection (redirects unauthenticated users)

/home/user/navrang/frontend/src/contexts/AuthContext.js
├─ Global authentication state
├─ Token management (localStorage/sessionStorage)
├─ Role-based access checks
└─ Login/logout functions
```

**Utility Functions (CRITICAL FOR INTEGRATION):**
```
/home/user/navrang/frontend/src/utils/api.js
├─ Axios HTTP client configuration
├─ Automatic JWT token injection
├─ Error handling (401 redirects to /login)
└─ Helper functions: get(), post(), put(), del()

/home/user/navrang/frontend/src/utils/notificationScheduler.js
├─ IST timezone handling
├─ Payment reminder scheduling
└─ Due date calculations

/home/user/navrang/frontend/src/utils/voucherGenerator.js
├─ Canvas-based receipt generation
└─ Image export for WhatsApp sharing
```

**Feature Pages:**
```
/home/user/navrang/frontend/src/pages/Dashboard.js (423 lines)
└─ Main dashboard & module navigation

/home/user/navrang/frontend/src/pages/CustomerInstallments.js (2,032 lines) 🔥
├─ Installment plan management
├─ Payment recording
├─ Customer debit handling
└─ Payment schedules

/home/user/navrang/frontend/src/pages/JewelleryEntry.js (536 lines)
├─ Jewellery inventory management
├─ Image upload & compression
└─ Voucher generation

/home/user/navrang/frontend/src/pages/UserManagement.js (720 lines) 🔐
├─ User CRUD operations
├─ Role assignment
├─ Password reset
└─ Permission management

/home/user/navrang/frontend/src/pages/DataManagement.js (359 lines)
├─ Admin data browser
└─ Collection browsing & deletion

/home/user/navrang/frontend/src/pages/SupplierMaster.js (321 lines)
└─ Supplier CRUD operations

/home/user/navrang/frontend/src/pages/SettlementForm.js (351 lines)
└─ Settlement creation & management

/home/user/navrang/frontend/src/pages/LedgerView.js (394 lines)
└─ Financial ledger & reporting

/home/user/navrang/frontend/src/pages/NotificationCenter.js (670 lines)
└─ Payment reminders & notifications
```

---

## CRITICAL BUGS & KNOWN ISSUES

### Bug #1: Customer Debits 500 Error ⚠️ CRITICAL
```
File: /home/user/navrang/backend/server.py
Lines: 1669-1704
Function: get_customer_debits()

Issue: Returns 500 when customer_id is not provided
Status Code: 500 Internal Server Error
Test: curl https://api.nj.zexus.co/api/customer-debits

Current Workaround:
- Removed "Pending Bills" from Data Management page
- Frontend only calls with customer_id parameter
```

### Bug #2: Password Hashing Migration ⚠️ CRITICAL
```
File: /home/user/navrang/backend/server.py
Lines: 48-49
Status: Code changed from SHA-256 to bcrypt ✅

Issue: Existing passwords won't work with bcrypt verification
Action: MUST reset all user passwords BEFORE deployment
Timeline: BEFORE users attempt login after migration
```

---

## DATABASE COLLECTIONS REFERENCE

```
users               → User accounts, roles, permissions
customers           → Customer master data
suppliers           → Supplier master data
jewellery_entries   → Inventory of jewellery items
installment_plans   → Payment plans for customers ⚡
installment_schedules → Individual installment due dates
installment_payments → Payment records against schedules
customer_debits     → Customer outstanding amounts ⚠️
settlements         → Supplier payment settlements
payment_reminders   → Due date reminders
pending_approvals   → Workflow approvals
sales_entries       → Customer sales records
```

---

## API ENDPOINTS BY CATEGORY

### Authentication
```
POST   /api/auth/login
GET    /api/users/me
POST   /api/auth/logout
```

### Users & Permissions
```
POST   /api/users
GET    /api/users (paginated)
DELETE /api/users/{id}
PUT    /api/users/{id}/permissions
POST   /api/users/change-password
POST   /api/users/{id}/reset-password
```

### Customers & Sales
```
POST   /api/customers
GET    /api/customers (paginated)
GET    /api/customers/{id}
PUT    /api/customers/{id}
DELETE /api/customers/{id}
GET    /api/customers/{id}/balance
```

### Installment Plans ⚡
```
POST   /api/installment-plans
GET    /api/customers/{id}/installment-plans
GET    /api/installment-plans/{id}/schedule
PUT    /api/installment-plans/{id}
DELETE /api/installment-plans/{id}
POST   /api/installment-plans/{id}/payments
GET    /api/installment-plans/{id}/payments
PUT    /api/installment-payments/{id}
DELETE /api/installment-payments/{id}
```

### Customer Debits ⚠️
```
POST   /api/customer-debits ✅
GET    /api/customer-debits ❌ (BUG: 500 error)
GET    /api/customer-debits?customer_id=xyz ✅
POST   /api/customer-debits/{id}/payments
GET    /api/customer-debits/{id}/payments
PUT    /api/customer-debits/{id}
DELETE /api/customer-debits/{id}
```

### File Upload & Jewellery
```
POST   /api/upload
POST   /api/jewellery-entries
GET    /api/jewellery-entries (paginated)
GET    /api/jewellery-entries/{id}
PUT    /api/jewellery-entries/{id}
DELETE /api/jewellery-entries/{id}
```

### Suppliers & Settlements
```
POST   /api/suppliers
GET    /api/suppliers (paginated)
PUT    /api/suppliers/{id}
DELETE /api/suppliers/{id}
POST   /api/settlements
GET    /api/settlements (paginated)
GET    /api/suppliers/{id}/settlements
PUT    /api/settlements/{id}
DELETE /api/settlements/{id}
```

### Ledger & Reporting
```
GET    /api/ledger
GET    /api/suppliers/{id}/ledger
GET    /api/approvals
POST   /api/approvals/{id}/approve
POST   /api/approvals/{id}/reject
```

---

## AUTHENTICATION FLOW

```
1. User navigates to /login
   └─ Login.js form captures username & password

2. User clicks "Sign In"
   └─ AuthContext.login() called with credentials

3. Frontend posts to POST /api/auth/login
   └─ Body: {username, password, remember_me}

4. Backend (server.py line 747) verifies:
   ├─ User exists in database
   ├─ Password matches (bcrypt verification)
   └─ Returns JWT token + user data

5. Frontend stores token:
   ├─ localStorage (if remember_me=true) - PERSISTENT
   └─ sessionStorage (if remember_me=false) - SESSION ONLY

6. All subsequent requests include:
   └─ Authorization: Bearer {token} header

7. Backend get_current_user() validates token:
   ├─ Decodes JWT signature
   ├─ Checks expiration (30 minutes)
   ├─ Looks up user in database
   └─ Injects current_user into endpoint

8. If token invalid or expired:
   └─ Returns 401 Unauthorized
   └─ Frontend clears tokens & redirects to /login
```

---

## SECURITY FEATURES IMPLEMENTED

✅ **Secure:**
- Bcrypt password hashing (12-round salting)
- JWT authentication (HS256, 30-min expiration)
- Magic byte file validation (not extension-based)
- Security headers middleware (HSTS, CSP, etc.)
- Rate limiting enabled (slowapi)
- CORS middleware configured
- File upload size limits (10MB max)

⚠️ **NOT Implemented:**
- Audit logging (no trail of deletions/changes)
- Two-Factor Authentication (2FA)
- Encryption at rest (data in plaintext)
- Refresh token rotation
- Virus scanning on uploads

---

## DEPLOYMENT CHECKLIST

### Before First Deploy
- [ ] Run `python backend/create_indexes.py`
- [ ] Verify all .env variables set
- [ ] Test full auth flow
- [ ] Verify MongoDB connection (TLS)
- [ ] Test file upload to R2
- [ ] Check CORS configuration

### Critical Variables
```bash
# Backend (.env)
MONGO_URL=mongodb+srv://...
DB_NAME=navrang_jewellers
JWT_SECRET_KEY=<32+ byte random string>
R2_ACCOUNT_ID=your_id
R2_ACCESS_KEY_ID=your_key
R2_SECRET_ACCESS_KEY=your_secret
R2_BUCKET_NAME=navratna-jewellers
R2_PUBLIC_URL=https://your.r2.dev

# Frontend (.env)
REACT_APP_BACKEND_URL=https://api.nj.zexus.co
REACT_APP_ONESIGNAL_APP_ID=your_app_id
```

### Password Migration (CRITICAL)
```bash
# Before deploying bcrypt changes:
# Option 1: Admin reset all passwords
python backend/create_admin.py

# Option 2: Run migration script
# (Create script to verify SHA-256, migrate to bcrypt)

# Option 3: Force password reset on first login
# (Implement in frontend login flow)
```

---

## COMMON DEBUGGING

### Customer Debits 500 Error
```
Endpoint: GET /api/customer-debits?page=1&page_size=20
Error: 500 Internal Server Error
Fix: Add customer_id parameter
Working: GET /api/customer-debits?customer_id=xyz

File: /home/user/navrang/backend/server.py
Lines: 1669-1704
Debug: Check data processing loop after paginate_results()
```

### Token Expired / 401 Unauthorized
```
Symptom: Login successful but actions return 401
Cause: JWT token expired (30-minute timeout)
Fix: User must re-login
File: /home/user/navrang/frontend/src/utils/api.js
Lines: 56-67 (auto-logout on 401)
```

### Failed File Upload
```
Symptom: "Invalid file type" or upload fails
Possible causes:
1. File type not JPEG/PNG/WebP (check magic bytes)
2. File size > 10MB (reduce before compress)
3. R2 credentials incorrect (check .env)
4. R2 bucket doesn't exist (create in Cloudflare)
File: /home/user/navrang/backend/server.py line 2020
```

### Data Not Showing After Refresh
```
Symptom: List shows data, but blank after refresh
Cause: Frontend not checking response.data.items (paginated)
Status: ✅ FIXED in latest code
File: Check /home/user/navrang/frontend/src/pages/DataManagement.js line 62
```

---

## PERFORMANCE TIPS

1. **Frontend:**
   - CustomerInstallments.js is 2,032 lines (largest page)
   - Consider splitting into sub-components if grows further
   - Image compression happens client-side (good!)

2. **Backend:**
   - All endpoints are paginated (max 100 items)
   - MongoDB indexes critical for large datasets
   - Run `create_indexes.py` before production

3. **Database:**
   - Current collections: 13 major collections
   - Estimated storage: ~50MB for 1,000 customers
   - Consider caching for reference data (suppliers)

---

## SUPPORT & DOCUMENTATION

**Complete Documentation Files:**
- `/home/user/navrang/CODEBASE_ARCHITECTURE_MAP.md` (42 KB)
  Full technical architecture and data flow
  
- `/home/user/navrang/CRITICAL_FINDINGS_SUMMARY.md`
  Priority-ordered findings and recommendations
  
- `/home/user/navrang/BACKEND_ISSUES.md`
  Known backend issues and status
  
- `/home/user/navrang/SECURITY_FIXES_APPLIED.md`
  Security improvements made
  
- `/home/user/navrang/API_DOCUMENTATION.md`
  API endpoint reference
  
- `/home/user/navrang/PRODUCTION_HEALTH_CHECK.md`
  Health check results and status

---

## SUMMARY

**What This App Does:**
- Manages jewellery business operations
- Tracks suppliers, inventory, and settlements
- Handles customer installment payments
- Generates payment receipts (canvas-based)
- Sends payment reminders (OneSignal)
- Integrates with WhatsApp for sharing receipts

**Technology Stack:**
- FastAPI (backend) + React 19 (frontend)
- MongoDB (database) + Cloudflare R2 (storage)
- OneSignal (notifications) + JWT (auth)
- Tailwind CSS + Radix UI (styling)

**Current Status:**
- ✅ Production-ready for single business
- ⚠️ Needs 2 critical bug fixes before scaling
- 🔒 Secure password hashing implemented
- 📊 Full pagination on all lists
- 🔐 Role-based access control working

**Next Priority Actions:**
1. Fix customer-debits 500 error
2. Handle password migration (SHA-256 → bcrypt)
3. Run database indexes
4. Verify environment variables
5. Test full authentication flow

