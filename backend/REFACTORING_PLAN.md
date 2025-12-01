# 🏗️ Navrang Backend Refactoring Plan

**Status:** Phase 1 Complete ✅ | Phase 2 Pending 🔄

---

## 🎯 Goals

Transform the monolithic 4,887-line `server.py` into a clean, modular, maintainable architecture.

### **Problems with Original Code:**
1. **4,887 lines in one file** - Impossible to navigate and maintain
2. **73 API endpoints** mixed with business logic
3. **26+ Pydantic models** buried in the middle
4. **Zero tests** - No safety net for changes
5. **Hard to add features** - Everything is interconnected
6. **Difficult for collaboration** - Multiple developers would conflict

### **Benefits of Refactored Code:**
1. **Modular & organized** - Easy to find and modify code
2. **Testable** - Can add unit/integration tests
3. **Scalable** - Easy to add new features
4. **Maintainable** - Clear separation of concerns
5. **Collaborative** - Multiple devs can work independently
6. **Professional** - Follows industry best practices

---

## 📋 Refactoring Phases

### ✅ **Phase 1: Core Infrastructure** (COMPLETED)

**What we did:**
1. Created modular directory structure
2. Extracted configuration → `app/config.py` (186 lines)
   - All environment variables
   - Configuration validation
   - Sentry initialization
3. Extracted database logic → `app/database.py` (169 lines)
   - MongoDB connection
   - Index creation for 13 collections
   - Connection lifecycle management
4. Split Pydantic models → `app/models/` (9 files, ~800 lines total)
   - `common.py` - Pagination
   - `user.py` - User auth models
   - `approval.py` - Approval system
   - `customer.py` - Customer models
   - `debit.py` - Customer debits
   - `supplier.py` - Supplier models
   - `jewellery.py` - Jewellery items
   - `settlement.py` - Settlements
   - `installment.py` - Installment plans (includes schedule generator)
   - `notification.py` - Payment reminders
5. Extracted services → `app/services/` (4 files, ~500 lines total)
   - `cache_service.py` - Redis caching
   - `scheduler_service.py` - Background jobs (3 scheduled tasks)
   - `notification_service.py` - OneSignal push notifications
   - `r2_service.py` - Cloudflare R2 file storage
6. Extracted utilities → `app/utils/` (3 files, ~200 lines total)
   - `security.py` - Password hashing, JWT tokens
   - `audit.py` - Audit logging system
   - `pagination.py` - Query pagination helper
7. Created auth dependencies → `app/dependencies.py` (107 lines)
   - `get_current_user()` - Auth middleware
   - `require_role()` - RBAC dependencies
   - `require_admin`, `require_admin_or_staff` shortcuts
8. Renamed original → `server_old.py` (temporary backup)
9. Created new `server.py` (temporary bridge to old code)

**Files created:** 23 new files
**Lines refactored:** ~2,000 lines extracted and organized
**Old code remaining:** ~2,887 lines (73 API endpoints)

**Result:** Clean, modular foundation ready for router extraction.

---

### 🔄 **Phase 2: Router Extraction** (NEXT PRIORITY)

**What needs to be done:**
Extract all 73 API endpoints from `server_old.py` into organized router files.

#### **Router Files to Create:**

1. **`app/routers/auth.py`** (3 endpoints)
   - `POST /auth/login` - User authentication
   - `POST /auth/logout` - User logout
   - `GET /auth/me` - Get current user

2. **`app/routers/users.py`** (12 endpoints)
   - User CRUD operations
   - User permissions management
   - Password management
   - User approval workflow

3. **`app/routers/customers.py`** (8 endpoints)
   - Customer CRUD
   - Sales entries
   - Customer balance calculations

4. **`app/routers/debits.py`** (6 endpoints)
   - Customer debit CRUD (Pending Bills)
   - Debit payments
   - Status tracking

5. **`app/routers/installments.py`** (12 endpoints)
   - Installment plan CRUD
   - Schedule generation
   - Payment recording
   - Plan management

6. **`app/routers/notifications.py`** (8 endpoints)
   - Payment reminder CRUD
   - Notification sending
   - Due date tracking

7. **`app/routers/suppliers.py`** (6 endpoints)
   - Supplier CRUD
   - Supplier ledger views

8. **`app/routers/jewellery.py`** (8 endpoints)
   - Jewellery entry CRUD
   - Approval workflow
   - Item tracking

9. **`app/routers/settlements.py`** (6 endpoints)
   - Settlement CRUD
   - Settlement types (fine metal, rate cut, money)
   - Ledger impact

10. **`app/routers/ledger.py`** (2 endpoints)
    - Supplier ledger calculations
    - Real-time balance updates

11. **`app/routers/files.py`** (2 endpoints)
    - Image upload to R2
    - Image management

12. **`app/routers/modules.py`** (2 endpoints)
    - Module settings CRUD
    - Module toggle

#### **How to Extract Each Router:**

1. Create router file: `app/routers/auth.py`
2. Add imports:
   ```python
   from fastapi import APIRouter, HTTPException, Request, Response, Depends
   from ..models.user import User, UserLogin, Token
   from ..database import get_database
   from ..utils.security import verify_password, create_access_token
   from ..utils.audit import create_audit_log
   from ..dependencies import get_current_user
   ```
3. Create router:
   ```python
   router = APIRouter(prefix="/api/auth", tags=["authentication"])
   ```
4. Copy endpoint functions from `server_old.py`
5. Update imports (change `from server_old import *` to use new modules)
6. Add router to `app/routers/__init__.py`
7. Register router in new `server.py`

#### **Final Step: New `server.py`**

Once all routers are extracted, rewrite `server.py`:

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.config import Config
from app.database import connect_to_mongodb, close_mongodb_connection, create_database_indexes
from app.services.cache_service import connect_redis, close_redis
from app.services.scheduler_service import start_scheduler, stop_scheduler
from app.routers import (
    auth_router, users_router, customers_router, debits_router,
    installments_router, notifications_router, suppliers_router,
    jewellery_router, settlements_router, ledger_router,
    files_router, modules_router
)

app = FastAPI(
    title="Navrang Jewellers API",
    description="Business Management System for Jewellery Operations",
    version="2.0.0",
    docs_url="/api/docs",
    redoc_url="/api/redoc"
)

# Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=Config.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Rate limiting
limiter = Limiter(key_func=get_remote_address, default_limits=["1000/minute"])
app.state.limiter = limiter

# Register routers
app.include_router(auth_router)
app.include_router(users_router)
app.include_router(customers_router)
app.include_router(debits_router)
app.include_router(installments_router)
app.include_router(notifications_router)
app.include_router(suppliers_router)
app.include_router(jewellery_router)
app.include_router(settlements_router)
app.include_router(ledger_router)
app.include_router(files_router)
app.include_router(modules_router)

# Startup/shutdown events
@app.on_event("startup")
async def startup():
    await connect_to_mongodb()
    await connect_redis()
    await create_database_indexes()
    start_scheduler()

@app.on_event("shutdown")
async def shutdown():
    await close_mongodb_connection()
    await close_redis()
    stop_scheduler()
```

**Estimated Time:** 6-8 hours (10-15 minutes per router × 12 routers + testing)

---

### 🧪 **Phase 3: Testing & Quality** (FUTURE)

**What needs to be done:**

1. **Add pytest test suite:**
   ```
   tests/
   ├── conftest.py              # Test fixtures
   ├── test_auth.py             # Auth tests
   ├── test_users.py            # User management tests
   ├── test_settlements.py      # Settlement tests (CRITICAL)
   ├── test_ledger.py           # Ledger calculation tests (CRITICAL)
   ├── test_installments.py     # Installment tests
   └── test_api_integration.py  # Full API flow tests
   ```

2. **Test critical business logic:**
   - Settlement calculations (fine metal, rate cut, cash)
   - Ledger balance calculations
   - Installment schedule generation
   - Payment allocation logic
   - Atomic operations (race condition prevention)

3. **Add code coverage:**
   - Target: 80%+ coverage on critical paths
   - Use pytest-cov for coverage reports

4. **API documentation enhancements:**
   - Add request/response examples
   - Document error codes
   - Add authentication flow diagrams

**Estimated Time:** 8-12 hours

---

### 🚀 **Phase 4: Enhancements** (FUTURE)

**Optional improvements:**

1. **Performance monitoring:**
   - Add performance middleware
   - Track slow queries
   - Monitor API response times

2. **Better error handling:**
   - Custom exception classes
   - Standardized error responses
   - User-friendly error messages

3. **Accessibility improvements:**
   - ARIA labels
   - Keyboard navigation
   - Screen reader support

4. **Advanced features:**
   - GraphQL API (optional)
   - WebSocket support for real-time updates
   - API versioning (/api/v1, /api/v2)

**Estimated Time:** Variable (depends on priority)

---

## 🎬 Getting Started with Phase 2

### **Option A: Extract All Routers (Recommended)**

Use Claude Code or another AI assistant to extract all routers in one session:

1. Start with `app/routers/auth.py` (simplest)
2. Then `app/routers/users.py`
3. Continue with remaining routers
4. Update `server.py` to use new routers
5. Delete `server_old.py`
6. Test thoroughly

### **Option B: Incremental Migration**

Extract routers one at a time:

1. Extract `auth.py` → Test → Commit
2. Extract `users.py` → Test → Commit
3. Continue incrementally...

Benefits: Safer, easier to debug
Drawback: Longer total time

---

## 📊 Progress Tracking

| Phase | Status | Lines Refactored | Files Created | Estimated Time | Actual Time |
|-------|--------|-----------------|---------------|----------------|-------------|
| **Phase 1: Core Infrastructure** | ✅ Complete | ~2,000 | 23 files | 4-6 hours | 3 hours |
| **Phase 2: Router Extraction** | 🔄 Pending | ~2,887 | 12 files | 6-8 hours | - |
| **Phase 3: Testing** | ⏸️ Waiting | N/A | ~7 files | 8-12 hours | - |
| **Phase 4: Enhancements** | ⏸️ Waiting | Variable | Variable | Variable | - |

---

## 🎯 Success Metrics

**Phase 1 Success Criteria:** ✅
- [x] No code duplication between new and old modules
- [x] All models work independently
- [x] Services can be imported and used
- [x] App still runs (via `server_old.py` import)

**Phase 2 Success Criteria:**
- [ ] All 73 endpoints migrated to routers
- [ ] `server_old.py` deleted
- [ ] No functionality broken
- [ ] API docs still accessible
- [ ] All manual tests pass

**Phase 3 Success Criteria:**
- [ ] 80%+ test coverage on critical paths
- [ ] All settlements tests pass
- [ ] All ledger calculation tests pass
- [ ] No regression bugs

---

## 🚨 Risks & Mitigation

| Risk | Mitigation |
|------|------------|
| Breaking existing functionality | Keep `server_old.py` until Phase 2 complete |
| Import circular dependencies | Use proper dependency injection |
| Database connection issues | Test startup/shutdown carefully |
| Missing environment variables | Validate config on startup |
| Performance regression | Benchmark before/after |

---

## 💡 Best Practices for Phase 2

1. **One router at a time** - Don't rush
2. **Test after each router** - Verify endpoints work
3. **Preserve all comments** - Don't lose context
4. **Keep audit logging** - Security is critical
5. **Maintain rate limits** - Don't remove security
6. **Update imports carefully** - Check all dependencies
7. **Run the app frequently** - Catch errors early

---

## 🆘 Troubleshooting

### **Import errors:**
- Check `app/__init__.py` exists in all folders
- Verify relative imports use `..` correctly
- Ensure `PYTHONPATH` includes backend directory

### **Database connection fails:**
- Check `.env` has correct `MONGO_URL`
- Verify MongoDB is running
- Test connection with `mongo` CLI

### **Redis errors:**
- Redis is optional - app gracefully degrades
- Check `REDIS_URL` in `.env`
- Ensure Redis server is running

### **R2 upload failures:**
- Verify R2 credentials in `.env`
- Check R2 bucket permissions
- Test with Cloudflare dashboard

---

**Last Updated:** 2025-12-01
**Version:** 1.0
**Author:** Claude (AI Assistant) + Navrang Team
