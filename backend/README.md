# Navrang Jewellers Management System - Backend API

**Version 2.0 - Modular Architecture**

A comprehensive jewellery business management system built with FastAPI, MongoDB, Redis, and Cloudflare R2.

---

## 🎯 What This App Does

Navrang is a complete ERP system for jewellery businesses, managing:

- **Supplier Management** - Track suppliers, gold items received, weights, purity, payments
- **Customer Management** - Customer database, sales, debits, installment plans
- **Settlement Processing** - Pay suppliers with cash, gold, or rate cuts
- **Payment Reminders** - Automated notifications (Push + WhatsApp ready)
- **User Management** - Multi-role access control (Admin, Staff, Karigar)
- **File Storage** - Cloud image storage on Cloudflare R2
- **Audit Logging** - Track every action for compliance
- **Real-time Ledger** - 50x faster with Redis caching

---

## 🏗️ Architecture (NEW - Version 2.0)

### **Before Refactoring:**
```
backend/
├── server.py (4,887 lines - EVERYTHING in one file!)
└── requirements.txt
```

### **After Refactoring (Phase 1 - Current):**
```
backend/
├── server.py (entry point)
├── server_old.py (original monolithic file - temporary)
│
├── app/ (NEW - Modular Architecture)
│   ├── config.py              # Environment configuration
│   ├── database.py            # MongoDB connection & indexing
│   ├── dependencies.py        # Auth dependencies
│   │
│   ├── models/                # Pydantic schemas (26+ models)
│   │   ├── user.py
│   │   ├── customer.py
│   │   ├── supplier.py
│   │   ├── jewellery.py
│   │   ├── settlement.py
│   │   ├── installment.py
│   │   ├── debit.py
│   │   ├── notification.py
│   │   └── ...
│   │
│   ├── routers/               # API endpoints (TODO: Extract 73 endpoints)
│   │   └── __init__.py       # Placeholder
│   │
│   ├── services/              # Business logic
│   │   ├── cache_service.py         # Redis caching
│   │   ├── scheduler_service.py     # Background jobs
│   │   ├── notification_service.py  # OneSignal push notifications
│   │   └── r2_service.py           # Cloudflare R2 file storage
│   │
│   └── utils/                 # Helpers
│       ├── security.py        # Password hashing, JWT
│       ├── audit.py           # Audit logging
│       └── pagination.py      # Query pagination
│
├── tests/ (TODO: Add pytest tests)
└── requirements.txt
```

---

## 📊 Refactoring Progress

### ✅ Phase 1: Core Infrastructure (COMPLETED)
- [x] Extract configuration → `app/config.py`
- [x] Extract database logic → `app/database.py`
- [x] Split models → `app/models/` (9 files, 26+ models)
- [x] Extract services → `app/services/` (4 files)
- [x] Extract utilities → `app/utils/` (3 files)
- [x] Create auth dependencies → `app/dependencies.py`
- [x] Backup original → `server_old.py`

### 🔄 Phase 2: Router Extraction (NEXT)
- [ ] Extract 73 API endpoints from `server_old.py` into `app/routers/`:
  - [ ] `auth.py` (3 endpoints)
  - [ ] `users.py` (12 endpoints)
  - [ ] `customers.py` (8 endpoints)
  - [ ] `debits.py` (6 endpoints)
  - [ ] `installments.py` (12 endpoints)
  - [ ] `notifications.py` (8 endpoints)
  - [ ] `suppliers.py` (6 endpoints)
  - [ ] `jewellery.py` (8 endpoints)
  - [ ] `settlements.py` (6 endpoints)
  - [ ] `ledger.py` (2 endpoints)
  - [ ] `files.py` (2 endpoints)
  - [ ] `modules.py` (2 endpoints)
- [ ] Remove `server_old.py` dependency
- [ ] Create new `server.py` with proper FastAPI app initialization

### 🧪 Phase 3: Testing & Documentation (FUTURE)
- [ ] Add pytest test suite
- [ ] Test critical endpoints (settlements, ledger)
- [ ] Add API documentation enhancements
- [ ] Performance benchmarking

### 🚀 Phase 4: Enhancements (FUTURE)
- [ ] Add comprehensive error handling
- [ ] Improve accessibility
- [ ] Performance monitoring
- [ ] Mobile app support

---

## 🚀 Quick Start

### **Prerequisites**
- Python 3.9+
- MongoDB (local or MongoDB Atlas)
- Redis (optional, for caching)
- Cloudflare R2 account (for file storage)

### **Installation**

1. **Clone and navigate:**
   ```bash
   cd navrang/backend
   ```

2. **Install dependencies:**
   ```bash
   pip install -r requirements.txt
   ```

3. **Configure environment:**
   ```bash
   cp .env.example .env
   # Edit .env with your credentials
   ```

4. **Create admin user:**
   ```bash
   python create_admin.py
   ```

5. **Run the server:**
   ```bash
   python server.py
   # Or with uvicorn:
   uvicorn server:app --reload
   ```

6. **Access API docs:**
   - Swagger UI: http://localhost:8000/api/docs
   - ReDoc: http://localhost:8000/api/redoc

---

## 🔧 Environment Variables

See `.env.example` for all configuration options.

**Critical variables:**
```bash
# Database
MONGO_URL=mongodb://localhost:27017
DB_NAME=navrang_jewellers

# Authentication (MUST be strong!)
JWT_SECRET_KEY=<generate with: openssl rand -hex 32>

# Redis (optional, for caching)
REDIS_URL=redis://localhost:6379

# Cloudflare R2 (file storage)
R2_ACCOUNT_ID=your-account-id
R2_ACCESS_KEY_ID=your-access-key
R2_SECRET_ACCESS_KEY=your-secret-key
R2_BUCKET_NAME=navrang-jewellers

# OneSignal (push notifications, optional)
ONESIGNAL_APP_ID=your-app-id
ONESIGNAL_REST_API_KEY=your-api-key

# Sentry (error monitoring, optional)
SENTRY_DSN=your-sentry-dsn
```

---

## 📡 API Endpoints

### **Authentication**
- `POST /api/auth/login` - User login (httpOnly cookie + JWT)
- `POST /api/auth/logout` - User logout
- `GET /api/auth/me` - Get current user

### **Users** (Admin only)
- `GET /api/users` - List all users
- `POST /api/users` - Create user
- `DELETE /api/users/{id}` - Soft delete user
- `POST /api/users/{id}/restore` - Restore deleted user
- `POST /api/users/change-password` - Change own password
- `POST /api/users/{id}/reset-password` - Admin reset password

### **Suppliers**
- `GET /api/suppliers` - List suppliers
- `POST /api/suppliers` - Create supplier
- `PUT /api/suppliers/{id}` - Update supplier
- `DELETE /api/suppliers/{id}` - Delete supplier
- `GET /api/ledger/{supplier_id}` - View supplier ledger

### **Jewellery Entries**
- `GET /api/jewellery-entries` - List entries
- `POST /api/jewellery-entries` - Create entry
- `PUT /api/jewellery-entries/{id}` - Update entry
- `DELETE /api/jewellery-entries/{id}` - Delete entry

### **Settlements**
- `GET /api/settlements` - List settlements
- `POST /api/settlements` - Create settlement
- `PUT /api/settlements/{id}` - Update settlement
- `DELETE /api/settlements/{id}` - Delete settlement

### **Customers**
- `GET /api/customers` - List customers
- `POST /api/customers` - Create customer
- `PUT /api/customers/{id}` - Update customer
- `GET /api/customers/{id}/balance` - Get customer balance

### **Installments**
- `GET /api/installment-plans` - List plans
- `POST /api/installment-plans` - Create plan
- `GET /api/installment-plans/{id}/schedule` - View schedule
- `POST /api/installment-payments` - Record payment

### **Notifications**
- `GET /api/payment-reminders` - List reminders
- `POST /api/payment-reminders` - Create reminder
- `GET /api/payment-reminders/due-today` - Get today's reminders

### **Files**
- `POST /api/upload-image` - Upload image to R2
- `GET /api/r2-images` - List uploaded images
- `DELETE /api/r2-images/{key}` - Delete image

---

## 🧪 Testing

```bash
# Run tests (TODO: Add pytest tests)
pytest

# Run with coverage
pytest --cov=app --cov-report=html
```

---

## 📦 Deployment

### **Render.com (Current)**
1. Connect GitHub repository
2. Set environment variables
3. Deploy backend service
4. Deploy frontend separately

### **Production Checklist**
- [ ] Strong JWT_SECRET_KEY (32+ bytes)
- [ ] MongoDB Atlas with authentication
- [ ] Redis Cloud for caching
- [ ] Cloudflare R2 configured
- [ ] Sentry error monitoring enabled
- [ ] CORS origins configured
- [ ] HTTPS enabled

---

## 🔒 Security Features

- **JWT Authentication** with httpOnly cookies (XSS protection)
- **Bcrypt password hashing** (secure, slow hashing)
- **Rate limiting** (1000 req/min global, 5 req/min for login)
- **CSRF protection** via SameSite cookies
- **SQL injection prevention** (NoSQL, parameterized queries)
- **Audit logging** for all critical actions
- **Role-based access control** (RBAC)
- **Soft delete** for data recovery
- **Security headers** (CSP, HSTS, X-Frame-Options)

---

## 🤝 Contributing

This is a private business application. For questions or issues, contact the development team.

---

## 📝 License

Proprietary - All rights reserved.

---

## 🆘 Support

For issues or questions:
1. Check `REFACTORING_PLAN.md` for migration status
2. Review API docs at `/api/docs`
3. Check logs for errors
4. Contact development team

---

**Version:** 2.0.0 (Modular Architecture)
**Last Updated:** 2025-12-01
**Status:** Phase 1 Complete ✅ | Phase 2 In Progress 🔄
