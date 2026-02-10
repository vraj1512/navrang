# Navrang Jewellers ERP - External Services & Integrations

## Service Inventory

### 1. Database - MongoDB
**Provider**: MongoDB (self-hosted or cloud)
**Configuration**: `MONGO_URL`, `DB_NAME`
**Purpose**: Primary database for all business data
**Driver**: Motor (async Python MongoDB driver)
**Features**:
- Automatic index creation on startup
- Collections for: users, customers, suppliers, orders, installments, debits, settlements, jewellery, inventory, gold_rates, approvals, notifications, etc.

**Cost**: Variable (free tier available on MongoDB Atlas)

---

### 2. Caching - Redis
**Provider**: Redis Cloud or self-hosted
**Configuration**: `REDIS_URL`
**Purpose**: 
- Application caching (300s TTL)
- Rate limiter storage (production clusters)
**Optional**: App works without Redis (caching disabled gracefully)

**Security Note**: Rate limiting falls back to in-memory if Redis unavailable (vulnerable to brute force after restarts)

**Cost**: Free tier available (30MB) at Redis Cloud

---

### 3. File Storage - Cloudflare R2
**Provider**: Cloudflare R2 (S3-compatible)
**Configuration**: 
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET_NAME`
- `R2_PUBLIC_URL`

**Purpose**: Storage for:
- Voucher images
- Product/jewellery images
- Order attachments
- Customer documents

**Backend**: Boto3 SDK via `r2_service.py`
**Frontend**: `r2Images.js`, `R2ImageManager` page

**Cost**: 10GB storage free, $0.015/GB after

---

### 4. Error Monitoring - Sentry
**Provider**: Sentry.io
**Configuration**: `SENTRY_DSN`, `SENTRY_RELEASE`
**Purpose**: Real-time error tracking and performance monitoring
**Integration**: 
- FastAPI integration
- Starlette integration
- 10% trace sampling
- Stack traces for unhandled exceptions

**Optional**: Can run without Sentry (logging only)

**Cost**: Free tier available (5k errors/month)

---

### 5. Push Notifications - OneSignal
**Provider**: OneSignal
**Configuration**
- Backend: `ONESIGNAL_APP_ID`, `ONESIGNAL_REST_API_KEY`
- Frontend: `REACT_APP_ONESIGNAL_APP_ID`

**Purpose**: Push notifications for:
- Payment reminders
- Order updates
- System alerts

**Integration**:
- Backend: `notification_service.py`
- Frontend: Native Web SDK with service worker
- Uses `OneSignalDeferred` pattern

**Optional**: App works without push notifications

**Cost**: Free tier (unlimited notifications, limited features)

---

### 6. AI Services

#### Option A: OpenAI
**Provider**: OpenAI
**Configuration**: `OPENAI_API_KEY`
**Services**:
- **Whisper** (whisper-1) - Voice-to-text for voice orders
- **GPT-4o Vision** - Image analysis for scan orders
- **GPT-4o-mini** - Text completions

**Used In**:
- Voice order entry
- Scan order entry (OCR)
- AI-powered features

**Cost**: Pay-per-use (varies by model)

#### Option B: Google Cloud AI
**Provider**: Google Cloud Platform
**Configuration**: 
- `GOOGLE_APPLICATION_CREDENTIALS`
- `GOOGLE_PROJECT_ID`
- `GOOGLE_API_KEY`

**Services**:
- **Speech API** (latest_long) - Voice recognition
- **Gemini 1.5 Flash** - Vision AI
- **Vision API** - Image analysis

**Used In**:
- Alternative to OpenAI for voice/vision features

**Cost**: Pay-per-use (varies by API)

**Configuration**: `AI_VOICE_PROVIDER`, `AI_VISION_PROVIDER` (openai or google)

---

### 7. WhatsApp Notifications

#### Option A: WhatsApp Web (Recommended for small business)
**Provider**: Personal WhatsApp account
**Configuration**: `WHATSAPP_PROVIDER=whatsapp_web`
**Features**:
- Scan QR code authentication
- Uses your personal WhatsApp
- **NO COST**

**Limitations**: Requires keeping a session active

#### Option B: Twilio WhatsApp API
**Provider**: Twilio
**Configuration**: 
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_WHATSAPP_NUMBER`

**Features**: Production-ready API
**Cost**: Pay-per-message (~$0.005-0.01 per message)

#### Option C: WhatsApp Business API
**Provider**: Meta (Facebook)
**Configuration**:
- `WHATSAPP_BUSINESS_PHONE_ID`
- `WHATSAPP_BUSINESS_ACCESS_TOKEN`
- `WHATSAPP_BUSINESS_VERIFY_TOKEN`

**Features**: Official business messaging
**Requirements**: Business verification required
**Cost**: Free tier available, then pay-per-conversation

**Configuration**: `WHATSAPP_PROVIDER`, `ENABLE_WHATSAPP_NOTIFICATIONS`

**Backend Service**: `whatsapp_service.py` (19KB)
**Frontend Util**: `whatsappIntegration.js`

---

### 8. Payment Processing - Stripe
**Provider**: Stripe
**Configuration**: Credentials not in .env.example (needs investigation)
**Purpose**: Payment gateway integration
**Integration**: Stripe SDK v14.1.0 installed

**Status**: Integration present but config not documented
**Cost**: 2.9% + $0.30 per transaction

---

### 9. Authentication - WebAuthn
**Provider**: Web Authentication API (browser standard)
**No external service required** - uses device biometrics
**Configuration**: 
- `WEBAUTHN_RP_ID` (domain)
- `WEBAUTHN_RP_NAME`
- `WEBAUTHN_ORIGIN`

**Purpose**: Passwordless biometric login
- Face ID
- Touch ID
- Passkeys

**Backend**: 
- Python `webauthn` library v2.2.0
- Router: `webauthn.py` (28KB)
- Model: `webauthn.py` (5KB)

**Frontend**:
- `@simplewebauthn/browser` v10.0.0
- `webauthn.js` utility
- `BiometricSetupModal`, `BiometricSettings` components

**Cost**: Free (browser standard)

---

### 10. Background Jobs - APScheduler
**Provider**: APScheduler (Python library)
**Configuration**: `SCHEDULER_MODE` (internal or external)
**Purpose**: Scheduled tasks for:
- Payment reminders
- Notification dispatch
- Data cleanup

**Architecture**: 
- **Production**: External worker process (recommended)
- **Development**: Can run internally

**Backend Service**: `scheduled_reminders.py`

**Cost**: Free (self-hosted)

---

### 11. Rate Limiting - SlowAPI
**Provider**: SlowAPI (Python library)
**Storage**: Redis (production) or in-memory (development)
**Configuration**: `REDIS_URL` (optional)
**Limits**: 1000 requests/minute global

**Security**: Prevents DoS attacks

**Cost**: Free (library only, uses Redis if available)

---

## Deployment Infrastructure

### Current Setup (Inferred from files)
- **Build Script**: `render-build.sh` suggests **Render.com** deployment
- **Frontend**: Static hosting (likely Render static site)
- **Backend**: Uvicorn server on Render

### Environment Configuration
- Development: Local `.env` files
- Production: Render dashboard environment variables

---

## Service Dependencies Summary

| Service | Required | Cost | Purpose |
|---------|----------|------|---------|
| MongoDB | ✅ Yes | Variable | Database |
| Redis | ⚠️ Optional | Free tier | Caching + rate limiting |
| Cloudflare R2 | ✅ Yes | ~Free | File storage |
| Sentry | ⚠️ Optional | Free tier | Error monitoring |
| OneSignal | ⚠️ Optional | Free | Push notifications |
| OpenAI/Google AI | ⚠️ Optional | Pay-per-use | Voice/Vision features |
| WhatsApp | ⚠️ Optional | Free-Paid | Message notifications |
| Stripe | ⚠️ Partial | 2.9% + $0.30 | Payments (config incomplete) |
| WebAuthn | ✅ Built-in | Free | Biometric auth |
| APScheduler | ✅ Built-in | Free | Background jobs |

---

## Cost Estimation (Monthly)

### Minimum (Free Tier)
- MongoDB Atlas: Free (512MB)
- Redis Cloud: Free (30MB)
- Cloudflare R2: Free (10GB)
- Sentry: Free (5k errors)
- OneSignal: Free
- **Total: $0/month**

### Small Business (~1000 customers)
- MongoDB Atlas: $9/month (Shared cluster)
- Redis Cloud: Free or $5/month
- Cloudflare R2: $0-5/month (depending on storage)
- Sentry: Free
- OneSignal: Free
- AI Services: $10-50/month (depends on usage)
- WhatsApp: $0 (WhatsApp Web) or $10-50/month (Twilio)
- Render Hosting: $7-25/month
- **Total: ~$35-150/month**

---

## Missing/Incomplete Configurations

1. **Stripe**: Integration exists but config not in `.env.example`
   - Need to investigate where credentials are set
   - May not be fully implemented

2. **COOKIE_DOMAIN**: Warning in production if not set
   - Affects cross-domain auth

3. **AI Provider Credentials**: Optional but needed for voice/scan features
   - Current status unknown

4. **WhatsApp Provider**: Multiple options, unclear which is active in production

---

## Recommendations

### Security
1. ✅ JWT secret validation (already strong - entropy checks)
2. ⚠️ **CRITICAL**: Ensure Redis is configured in production for rate limiting
3. ⚠️ Set `COOKIE_DOMAIN` for production deployment
4. ✅ CORS properly restricted (no wildcards in production)

### Performance
1. Redis caching recommended for production
2. Consider CDN for R2 images (Cloudflare has built-in CDN)
3. Monitor Sentry for performance bottlenecks

### Cost Optimization
1. Start with WhatsApp Web (free) before upgrading to Twilio
2. Use OpenAI OR Google (not both) to reduce complexity
3. MongoDB free tier sufficient for <500 customers

### Reliability
1. Set up external scheduler worker in production (already recommended in code)
2. Configure Sentry for production error monitoring
3. Enable Redis for consistent rate limiting

---

## Next Steps

1. [ ] Verify which services are actually configured in production `.env`
2. [ ] Check Stripe integration completeness
3. [ ] Document WhatsApp provider in use
4. [ ] Verify AI services are working
5. [ ] Review error logs for service-related issues
