# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Navrang Jewellers is a full-stack ERP system for jewellery business operations including order management, inventory tracking, customer finance (installments/debits), supplier management, and AI-powered voice/vision order entry.

## Development Commands

### Backend (Python/FastAPI)
```bash
# Local development (from backend/)
python server.py                           # Run API server on port 8000

# Tests
pytest                                     # Run all tests
pytest tests/test_file.py -v              # Run specific test file

# Linting
flake8 app/ --max-line-length=100         # Lint check
black app/ --check                        # Format check
isort app/ --check                        # Import order check

# Scheduler worker (runs background jobs)
python -m app.scheduler.worker            # Start scheduler standalone
```

### Frontend (React)
```bash
# Development (from frontend/)
npm start                                  # Run dev server on port 3000
npm run build                              # Production build

# Linting
npx eslint src/                           # Lint check
```

### Docker (from root)
```bash
docker compose up -d                       # Start all services (MongoDB, backend, frontend)
docker compose up mongodb                  # Start only MongoDB
docker compose logs -f backend             # View backend logs
```

## Architecture

### Backend Structure
```
backend/
├── server.py              # FastAPI app entry point, router registration
├── app/
│   ├── config/            # Environment configuration (Config class with validation)
│   ├── database.py        # MongoDB connection, indexes, default users
│   ├── dependencies.py    # Auth dependencies (get_current_user, require_role)
│   ├── models/            # Pydantic models (order, user, customer, etc.)
│   ├── routers/           # 23+ API routers, one per domain
│   ├── services/          # Business logic (pdf_generator, r2_service, ai_*, etc.)
│   ├── scheduler/         # Background jobs (runs as separate worker process)
│   ├── middleware/        # Request ID, authentication middleware
│   └── utils/             # Helpers (security, audit, datetime_utils)
```

### Frontend Structure
```
frontend/src/
├── App.js                 # Route definitions, lazy-loaded pages
├── auth/                  # Login, ProtectedRoute
├── contexts/              # AuthContext, ModalContext
├── components/            # Reusable UI (shadcn/ui based)
├── pages/                 # Route pages (Dashboard, orders/, hubs/)
├── utils/                 # API client, helpers (api.js, webauthn.js)
└── config/                # Environment validation
```

## Key Patterns

### Authentication
- JWT stored in httpOnly cookies (NOT localStorage or Authorization headers)
- Frontend uses `withCredentials: true` for all API calls (see `frontend/src/utils/api.js`)
- Backend validates via `get_current_user` dependency in `app/dependencies.py`
- WebAuthn biometric authentication available (see `app/routers/webauthn.py`)

### Backend Router Pattern
Each router in `app/routers/` is a standalone module exported via `__init__.py`:
```python
# Router files use: router = APIRouter(prefix="/resource", tags=["Resource"])
# server.py imports and includes with: app.include_router(xxx_router, prefix="/api")
```

### User Roles & Authorization
- Roles: `admin`, `staff`, `karigar` (see `UserRole` enum in `app/models/user.py`)
- Use `require_role([UserRole.ADMIN])` dependency for role-based access
- Users have `allowed_modules` list for fine-grained permissions

### MongoDB Transactions
- Requires replica set configuration (not standalone MongoDB)
- **Note**: Oracle VPS runs standalone MongoDB, so transactions are disabled
- Server validates replica set on startup and logs warning if unavailable
- Code should gracefully handle missing transaction support

### Scheduler Jobs
- Run as **separate worker process** (`python -m app.scheduler.worker`)
- Uses Redis-based distributed lock to prevent duplicate execution across instances
- **Redis required** - use free Redis Cloud tier (30MB) if not running local Redis
- Jobs defined in `app/scheduler/jobs.py` and `app/services/scheduled_reminders.py`

### File Storage
- Cloudflare R2 for images and PDFs (see `app/services/r2_service.py`)
- Presigned URLs for secure temporary access
- Voucher PDFs auto-deleted after 84 hours (configurable via `VOUCHER_RETENTION_HOURS`)

### AI Services
- Voice: OpenAI Whisper or Google Speech-to-Text (configurable via `AI_VOICE_PROVIDER`)
- Vision: OpenAI GPT-4o or Google Gemini (configurable via `AI_VISION_PROVIDER`)
- See `app/services/ai_voice_service.py` and `ai_vision_service.py`

## Environment Variables

### Backend (see `backend/.env.example`)
Required: `MONGO_URL`, `DB_NAME`, `JWT_SECRET_KEY`, `R2_*` credentials, `CORS_ORIGINS`
Optional: `REDIS_URL`, `SENTRY_DSN`, `OPENAI_API_KEY`, `GOOGLE_*` credentials

### Frontend (see `frontend/.env.example`)
Required: `REACT_APP_BACKEND_URL`
Optional: `REACT_APP_COOKIE_DOMAIN`, `REACT_APP_ONESIGNAL_APP_ID`

## Important Conventions

- **Timezone**: All timestamps stored as ISO strings in IST (Asia/Kolkata)
- **IDs**: UUID strings (not ObjectId), generated client-side or server-side
- **Soft deletes**: Users have `deleted_at` field, filtered at query level
- **API prefix**: All backend routes use `/api` prefix
- **Error handling**: Frontend sanitizes error messages to hide internal details (see `api.js`)

## Production Deployment

All services hosted on Oracle Cloud Ubuntu VPS (Always Free tier) using Docker:

- **Docker Compose**: `docker compose up -d` starts all services
- **Backend**: Gunicorn + 4 Uvicorn workers (see `Dockerfile`)
- **Frontend**: nginx serving static build
- **MongoDB**: Docker container (standalone mode - no replica set)
- **Redis**: Free tier (Redis Cloud or similar) - required for scheduler locks and rate limiting

### Oracle VPS Notes
- MongoDB runs in standalone mode (no replica set), so transactions are disabled
- Scheduler requires Redis for distributed locking - use free Redis Cloud tier (30MB free)
- All services communicate via Docker network (`nj-network`)

---

## Recent Changes (Session 2026-02-17)

### 1. PDF Address Fix
- **File**: `backend/app/services/pdf_generator.py`
- **Change**: Updated both `generate_settlement_pdf` and `generate_supplier_return_pdf` to include full address with city, state, and pin_code (not just address field)
- **Lines affected**: ~370-385 (settlement), ~1555-1570 (supplier return)

### 2. Parcel Sticker Box Added
- **File**: `backend/app/services/pdf_generator.py`
- **Change**: Added 6cm x 6.2cm sticker box at bottom of supplier return PDF (same as settlement PDF)
- **Purpose**: Staff can cut and paste on parcel box
- **Contains**: Supplier name, address, phone, insurance value, company details

### 3. QR Code Delivery Tracking System (NEW FEATURE)

#### New Files Created:
- `backend/app/routers/delivery.py` - Public delivery confirmation endpoints
- `backend/.env.local` - Local dev config template
- `frontend/.env.local` - Frontend local dev config

#### Files Modified:
- `backend/app/models/settlement.py` - Added: `delivery_token`, `delivery_status`, `delivered_at`, `delivery_confirmed_by`
- `backend/app/models/supplier_return.py` - Added same delivery fields
- `backend/app/services/pdf_generator.py`:
  - Added QR code generation functions (`generate_delivery_token`, `generate_qr_code_image`)
  - Updated `generate_settlement_pdf` to return `(pdf_bytes, delivery_token)` tuple
  - Updated `generate_supplier_return_pdf` to return `(pdf_bytes, delivery_token)` tuple
  - QR code section added to both PDFs with scan-to-confirm-delivery feature
- `backend/app/routers/exports.py` - Saves delivery token when generating settlement PDF
- `backend/app/routers/supplier_returns.py` - Saves delivery token when generating return PDF
- `backend/app/routers/__init__.py` - Registered `delivery_router`
- `backend/app/config/__init__.py` - Added `DELIVERY_BASE_URL` config
- `backend/server.py` - Registered delivery router (NO /api prefix - public endpoints)

#### How It Works:
1. When staff generates a PDF, a unique `delivery_token` is created
2. QR code is embedded in PDF with URL: `{DELIVERY_BASE_URL}/delivery/{type}/{token}`
3. Recipient scans QR code → opens public page → enters name/phone → confirms delivery
4. Dashboard can track which vouchers were delivered via `/api/delivery/status`

#### API Endpoints Added:
- `GET /delivery/{voucher_type}/{token}` - Public delivery confirmation page (HTML)
- `POST /delivery/{voucher_type}/{token}/confirm` - Confirm delivery (public, no auth)
- `GET /api/delivery/status` - List pending/recent deliveries (requires auth)

#### Config Required:
Add to `.env`:
```
DELIVERY_BASE_URL=https://nj.zexus.co
```

### 4. Local Development Setup (Incomplete)
- Created `.env.local` templates for backend and frontend
- SSH tunnel method documented but not tested
- User couldn't get local development working

---

## TODO / Next Steps

1. **Test QR Code Feature** - Deploy to VPS and test:
   - Generate a settlement PDF → check QR code appears
   - Scan QR code → check delivery page opens
   - Confirm delivery → check status updates in DB

2. **Frontend Delivery Dashboard** - Need to add UI to show delivery status:
   - Page or component to show pending deliveries
   - Show which vouchers were delivered and when

3. **Local Development** - Still need to set up properly for testing before deployment
