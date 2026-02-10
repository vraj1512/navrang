# Navrang Jewellers ERP - Backend Architecture

## Technology Stack

### Core Framework
- **FastAPI** v0.110.1 - Modern Python web framework
- **Uvicorn** - ASGI server
- **Python 3.x** with async/await support

### Database & Caching
- **MongoDB** - Primary database (Motor async driver)
- **Redis** - Caching layer (optional, graceful degradation)
  - Used for rate limiting storage
  - Cache TTL: 300 seconds default

### File Storage
- **Cloudflare R2** - S3-compatible object storage
  - Bucket configuration required
  - Public URL for file access
  - Boto3 SDK for interaction

### Authentication & Security
- **JWT Tokens** - HttpOnly cookies
  - Algorithm: HS256
  - Token expiry: 30 minutes default
  - Requires strong secret key (32+ bytes, high entropy)
- **WebAuthn** - Biometric authentication support
  - Passkey/Face ID/Touch ID login
- **Rate Limiting** - SlowAPI (1000 requests/minute global)
  - Redis-backed for multi-server support
  - In-memory fallback (resets on restart)

### External Services

#### Monitoring & Error Tracking
- **Sentry** - Error monitoring (optional)
  - FastAPI + Starlette integrations
  - 10% trace sampling rate
  - Release tracking

#### Notifications
- **OneSignal** - Push notifications (optional)
- **WhatsApp Integration** - Multiple providers:
  - `whatsapp_web` - Personal WhatsApp (QR scan, free)
  - `twilio` - Twilio API
  - `whatsapp_business` - Official Business API
  - `test_mode` - Logging only

#### AI Services (Phase 13 & 14)
- **Voice Processing**:
  - OpenAI Whisper (whisper-1)
  - Google Cloud Speech (latest_long)
- **Vision Processing**:
  - OpenAI GPT-4o Vision
  - Google Gemini 1.5 Flash
- **Completions**:
  - OpenAI GPT-4o-mini
- Additional AI libraries: LiteLLM, Hugging Face Hub

#### Payment Processing
- **Stripe** v14.1.0 - Payment gateway integration

## Application Structure

### Models (17 files)
Located in `/backend/app/models/`

Core entities:
- `user.py` - User accounts and roles
- `customer.py` - Customer management
- `supplier.py` - Supplier details
- `jewellery.py` - Jewellery products
- `order.py` - Order management (largest: 30KB)
- `order_template.py` - Order templates
- `inventory.py` - Inventory tracking
- `installment.py` - Payment installments
- `debit.py` - Debit transactions
- `settlement.py` - Financial settlements
- `supplier_return.py` - Faulty item returns
- `gold_rate.py` - Gold rate tracking
- `approval.py` - Approval workflows
- `notification.py` - Notification records
- `webauthn.py` - Biometric credentials
- `common.py` - Shared models

### Routers (30 files)
Located in `/backend/app/routers/`

#### Core Routes
- `core.py` - Root endpoint
- `auth.py` - Authentication (login, logout, token refresh)
- `users.py` - User management
- `health.py` - Health checks
- `modules.py` - Module access control

#### Business Logic (Customer-facing)
- `customers.py` - Customer CRUD
- `orders.py` - Order management (largest: 88KB + 82KB backup)
- `order_templates.py` - Template management
- `installments.py` - Installment tracking
- `customer_portal.py` - Customer self-service

#### Inventory & Products
- `jewellery.py` - Product catalog
- `inventory.py` - Stock management
- `gold_rates.py` - Gold pricing

#### Financial Operations
- `debits.py` - Debit transactions
- `settlements.py` - Settlement processing
- `ledger.py` - Financial ledger

#### Supplier Management
- `suppliers.py` - Supplier CRUD
- `supplier_returns.py` - Return processing

#### Administration
- `approvals.py` - Approval workflows (33KB)
- `notifications.py` - Notification delivery
- `reminders.py` - Reminder scheduling
- `files.py` - File uploads (25KB)
- `analytics.py` - Business analytics
- `reports.py` - Report generation
- `exports.py` - Data exports
- `purge.py` - Data cleanup (25KB)

#### Advanced Features
- `ai.py` - AI voice/vision services
- `webauthn.py` - Biometric authentication (28KB)

### Services (10 files)
Located in `/backend/app/services/`

- `cache_service.py` - Redis caching abstraction
- `r2_service.py` - Cloudflare R2 file operations
- `notification_service.py` - Push notification dispatch
- `whatsapp_service.py` - WhatsApp message delivery (19KB)
- `pdf_generator.py` - PDF document generation (56KB - largest service)
- `export_service.py` - Data export utilities
- `scheduled_reminders.py` - Reminder scheduling (11KB)
- `ai_voice_service.py` - Speech-to-text processing
- `ai_vision_service.py` - Image analysis
- `__init__.py` - Service initialization

### Middleware (3 files)
Located in `/backend/app/middleware/`

- Request ID tracking
- Authentication middleware
- (3rd middleware - needs exploration)

### Utilities (8 files)
Located in `/backend/app/utils/`

- Various helper functions (needs exploration)

### Background Jobs
Located in `/backend/app/scheduler/`

- 3 files for scheduled tasks
- APScheduler v3.10.4
- **Note**: Scheduler disabled in API process (runs as standalone worker)

## Configuration Management

### Environment Variables
Defined in `/backend/app/config/__init__.py` with strict validation:

**Required**:
- `JWT_SECRET_KEY` - Must be 32+ bytes with high entropy
- `MONGO_URL` - MongoDB connection string
- `DB_NAME` - Database name
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` - R2 credentials
- `R2_BUCKET_NAME` - Storage bucket name
- `CORS_ORIGINS` - Allowed origins (no wildcards in production)

**Optional**:
- `REDIS_URL` - Caching enabled if set
- `SENTRY_DSN` - Error monitoring
- `ONESIGNAL_APP_ID`, `ONESIGNAL_REST_API_KEY` - Push notifications
- AI provider credentials (OpenAI, Google Cloud)
- WhatsApp provider credentials
- `COOKIE_DOMAIN` - For cross-domain auth

### Validation Features
- JWT secret entropy check (Shannon entropy, character diversity)
- CORS wildcard prevention in production
- Scheduler mode validation (internal vs external)
- Automatic service enablement based on credentials

## API Structure

- **Total Routers**: 23
- **Total Endpoints**: 140+
- **API Prefix**: `/api`
- **Documentation**: `/api/docs` (Swagger), `/api/redoc`
- **Version**: 2.0.0 (Phase 2 - Modular Architecture)

### Key Endpoints
- `/` - Root health check
- `/api/server-info` - Server metadata (admin only)
- Health monitoring endpoints
- Authentication endpoints
- Business operation endpoints

## Database Management

### Initialization
- Automatic index creation on startup
- Default user initialization
- Located in `app/database.py` (21KB)

### Migration Scripts
- `create_indexes.py` - Index management (15KB)
- `migrate_voucher_images.py` - Image migration (4.7KB)
- `cleanup_duplicates.py` - Deduplication (2.5KB)
- Utility: `check_hardcoded_rates.py` - Rate validation

## Deployment

### Build Script
- `render-build.sh` - Deployment automation

### Requirements
- Python dependencies in `requirements.txt` (143 packages)
- Node.js >= 18.0.0, npm >= 9.0.0 (for frontend)

### Production Considerations
- External scheduler worker recommended
- Redis required for rate limiting in clusters  
- Strong JWT secret mandatory
- Sentry recommended for monitoring
- Cookie domain required for cross-domain auth

## Security Features

1. **Rate Limiting** - Global and endpoint-specific
2. **JWT Validation** - Strong secret enforcement
3. **CORS Control** - Strict origin validation
4. **Request ID Tracking** - Audit trail
5. **Global Exception Handler** - Safe error responses
6. **Role-based Access Control** - Admin/user permissions
7. **WebAuthn Support** - Passwordless authentication

## Known Issues to Investigate

Based on file structure:
1. **orders.py.bak** - Backup file present (82KB) - suggests recent major changes or rollback
2. **Scheduler Architecture** - Intentionally disabled in API, requires separate worker process
3. **Redis Dependency** - Rate limiting vulnerable after restarts if Redis not configured

## Next Steps for Analysis

1. ✅ Backend architecture mapped
2. [ ] Frontend structure analysis
3. [ ] Database schema review
4. [ ] API endpoint testing
5. [ ] Error handling patterns
6. [ ] Performance bottlenecks
7. [ ] Bug identification
