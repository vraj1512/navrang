# NAVRANG JEWELLERY SYSTEM - QUICK REFERENCE FOR AI AGENTS

> **Purpose:** This document provides essential context for any AI agent working on this codebase. Read this FIRST before making changes.

---

## WHAT IS THIS APP?

**Navrang Jewellery Management System** - A production application for a gold jewellery shop in Junagadh, Gujarat, India.

- **Live URL:** https://nj.zexus.co (PWA enabled)
- **API URL:** https://api.nj.zexus.co
- **Business:** Tracks gold purchases from suppliers, customer sales, installment plans, and financial settlements

### CRITICAL WARNING
```
⚠️ THIS IS A LIVE PRODUCTION SYSTEM HANDLING REAL GOLD TRANSACTIONS
⚠️ NEVER RUN DESTRUCTIVE DATABASE COMMANDS
⚠️ ALWAYS TEST CHANGES THOROUGHLY
```

---

## TECH STACK AT A GLANCE

```
Frontend:  React 19 + Tailwind CSS + shadcn/ui (60+ Radix components)
Backend:   FastAPI (async Python) + Pydantic models
Database:  MongoDB Atlas (NoSQL)
Cache:     Redis Cloud
Storage:   Cloudflare R2 (images)
Auth:      JWT tokens in httpOnly cookies
Push:      OneSignal
Scheduler: APScheduler
Hosting:   Render.com (both frontend & backend)
```

---

## DIRECTORY STRUCTURE

```
navrang/
├── backend/
│   └── app/
│       ├── models/      # 11 Pydantic models (user, customer, jewellery, etc.)
│       ├── routers/     # 20 API routers (6,090 lines of endpoints)
│       ├── services/    # Business logic (scheduler, cache, R2, PDF, notifications)
│       └── utils/       # Helpers (audit, security, datetime, pagination)
│
├── frontend/
│   └── src/
│       ├── pages/       # 16 page components
│       ├── components/  # 74+ reusable components + 62 UI components
│       ├── contexts/    # AuthContext for state management
│       └── utils/       # API client, helpers
│
└── docs/                # Documentation (you are here)
```

---

## USER ROLES

| Role | Access Level | Notes |
|------|-------------|-------|
| `admin` | Full access | Owner/manager - can do everything |
| `staff` | Limited | Data entry, may require approval for some actions |
| `karigar` | **NOT IMPLEMENTED** | Role exists in code but no UI/portal! |

### Key User Fields
```python
User:
  - allowed_modules[]     # Fine-grained feature access
  - requires_approval     # If true, staff entries go to approval queue
  - is_active            # Account enable/disable
  - allowed_login_start   # Time restriction (e.g., "09:00")
  - allowed_login_end     # Time restriction (e.g., "21:00")
```

---

## DATABASE COLLECTIONS

| Collection | Purpose |
|------------|---------|
| `users` | User accounts with roles & permissions |
| `customers` | Customer master data (name, contact) |
| `suppliers` | Gold suppliers/vendors |
| `jewellery_entries` | Incoming jewellery records with items[] |
| `settlements` | Payments to suppliers (fine/rate-cut/cash) |
| `customer_debits` | Pending customer bills |
| `installment_plans` | Customer payment plans |
| `installment_schedules` | Auto-generated due dates |
| `installment_payments` | Actual payment records |
| `payment_reminders` | Notification queue |
| `pending_approvals` | Staff entries awaiting admin approval |
| `module_settings` | Feature toggles |
| `audit_logs` | All actions logged for compliance |
| `sales_entries` | Customer transaction history |

---

## AUTHENTICATION FLOW

```
1. POST /auth/login → Validates credentials
2. Creates JWT token
3. Sets httpOnly cookie (secure, SameSite=Lax)
4. Also returns token in response body (backward compat)
5. All requests use get_current_user dependency
6. Validates: token valid + user exists + not deleted + is_active
```

### Key Files
- `backend/app/routers/auth.py` - Login/logout endpoints
- `backend/app/dependencies.py` - Auth dependencies (get_current_user, require_role)
- `frontend/src/contexts/AuthContext.js` - Frontend auth state
- `frontend/src/auth/ProtectedRoute.js` - Route protection

---

## API ENDPOINT PATTERNS

### Authorization Decorators
```python
# Require specific roles
@router.get("/admin-only", dependencies=[Depends(require_admin)])
@router.get("/staff-access", dependencies=[Depends(require_admin_or_staff)])

# Require module access
@router.get("/ledger", dependencies=[Depends(require_module_access('module4'))])

# Just authenticated
async def endpoint(current_user: dict = Depends(get_current_user)):
```

### Rate Limiting
```python
@limiter.limit("5/minute")   # Login
@limiter.limit("60/minute")  # Financial operations
@limiter.limit("20/minute")  # File uploads
```

---

## CORE BUSINESS WORKFLOWS

### 1. Jewellery Entry Flow
```
Staff creates entry → If requires_approval=true → Goes to pending_approvals
                   → If admin or requires_approval=false → Auto-approved
Admin approves/rejects → Entry moves to jewellery_entries collection
```

### 2. Settlement Flow
```
Create settlement (fine_metal/rate_cut/money) → Same approval logic as above
Settlement reduces supplier balance in ledger
```

### 3. Customer Debit Flow
```
Create debit → Status: pending
Record payments → Status updates to partial/paid
Overdue check runs at 1 AM → Status: overdue
```

### 4. Installment Flow
```
Create plan → Auto-generates schedules based on frequency
Record payments → Updates schedule status + plan totals
Overdue check at 1 AM → Updates schedule status
```

---

## BACKGROUND JOBS

**Location:** `backend/app/services/` (TWO files - needs consolidation!)

| Time | Job |
|------|-----|
| 1:00 AM | Update overdue debits |
| 1:05 AM | Update overdue schedules |
| 2:00 AM | Cache cleanup |
| 9:00 AM | Send payment reminders |
| Every 6h | Create payment reminders |
| Hourly | Send pending notifications (11AM-9PM IST only) |

---

## IMAGE HANDLING

- All images stored in **Cloudflare R2**
- Upload via `POST /upload` → Returns R2 key
- Serve via `GET /images/{key}` → Authenticated access
- Images referenced by R2 key in database (e.g., `voucher_images[]`)

---

## CACHING

- **Redis** used for:
  - Dashboard metrics (2-min TTL)
  - Ledger data (5-min TTL)
  - Rate limiting counters
- Cache invalidation on relevant data changes

---

## COMMON PATTERNS

### IST Timezone
```python
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat
```

### Soft Delete
```python
# Users and suppliers use soft delete
{"deleted_at": "2025-01-01T00:00:00+05:30"}  # Not null = deleted
```

### Pagination
```python
from app.utils.pagination import paginate
# Returns: { items: [], total: N, page: 1, page_size: 20, total_pages: M }
```

### Audit Logging
```python
from app.utils.audit import create_audit_log
await create_audit_log(
    action="payment",
    resource_type="settlement",
    resource_id=settlement_id,
    user=current_user,
    details={"amount": 50000}
)
```

---

## KNOWN ISSUES & GAPS

1. **Karigar role has no portal** - Role exists but zero frontend
2. **Two scheduler files** - `background_scheduler.py` and `scheduler_service.py` overlap
3. **No Hallmark Center integration** - External partner workflow missing
4. **WhatsApp integration** - File exists but is placeholder
5. **No AI monitoring** - Planned but not implemented

---

## WHEN MAKING CHANGES

### DO:
- Read the existing model before modifying
- Follow existing patterns (Pydantic models, async/await)
- Add audit logging for sensitive operations
- Invalidate cache when data changes
- Test with both admin and staff roles

### DON'T:
- Run destructive database operations
- Modify authentication without thorough testing
- Skip validation on financial fields
- Forget to handle R2 image cleanup on deletions
- Ignore rate limiting for new endpoints

---

## KEY FILES TO UNDERSTAND

| File | Why It Matters |
|------|---------------|
| `backend/app/models/user.py` | User model + roles |
| `backend/app/dependencies.py` | All auth logic |
| `backend/app/routers/jewellery.py` | Core business logic example |
| `backend/app/routers/approvals.py` | Approval workflow |
| `frontend/src/contexts/AuthContext.js` | Frontend auth |
| `frontend/src/App.js` | All routes defined here |

---

## FUTURE PLANS (Not Yet Implemented)

1. **Karigar Portal** - Mobile-first work order management
2. **Hallmark Center Portal** - External partner integration
3. **AI Manager** - Anomaly detection, workflow monitoring
4. **WhatsApp Integration** - Customer notifications, daily reports

---

*Last Updated: December 26, 2025*
*For detailed audit: See SYSTEM_AUDIT_2025.md*
