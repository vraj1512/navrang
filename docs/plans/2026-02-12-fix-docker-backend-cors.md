# Fix Docker Backend Startup and CORS Issues

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix backend container crash (gunicorn worker boot failure) and resulting CORS errors preventing login on production Docker deployment.

**Architecture:** The backend was requiring Redis in production (enforced by `Config.validate()`), causing the app to crash since no Redis was available. Fixed by making Redis optional - falling back to in-memory rate limiting for low-traffic deployments.

**Tech Stack:** Docker Compose, Python FastAPI, Gunicorn

---

## Root Cause Analysis

1. **Backend Crash**: `backend/app/config/__init__.py:191-198` required `REDIS_URL` when `ENVIRONMENT=production`
2. **Missing Redis**: VPS deployment doesn't have Redis (free tier usage, no budget for paid Redis)
3. **CORS Error**: Frontend gets 502 from crashed backend, so no CORS headers are present

---

## Task 1: Build and Deploy Updated Backend

**Status:** ✅ **COMPLETED** - Redis requirement removed from config validation

**Change Made:**
- Modified `backend/app/config/__init__.py` lines 190-203
- Redis is now optional - warns but doesn't crash if missing
- In-memory rate limiting is used for low-traffic deployments

**Step 1: Commit the config change**

```bash
git add backend/app/config/__init__.py
git commit -m "fix: make Redis optional for production deployment

- Remove mandatory REDIS_URL requirement in production
- Fall back to in-memory rate limiting for low-traffic deployments
- Allow running on VPS without external Redis dependency"
```

**Step 2: Push to remote**

```bash
git push origin main
```

**Step 3: Pull latest code on VPS**

```bash
ssh ubuntu@zexus-network
cd ~/navrang
git pull
```

---

## Task 2: Rebuild Docker Container

**Files:**
- None (deployment)

**Step 1: Stop backend container**

Run on VPS:
```bash
cd ~/navrang
docker-compose stop backend
```

**Step 2: Rebuild backend with new code**

```bash
docker-compose build backend
```

**Step 3: Start backend**

```bash
docker-compose up -d backend
```

**Step 4: Check logs for successful startup**

```bash
docker logs nj-backend --tail 50
```

Expected output:
- `Rate limiter: Using in-memory storage` (warning, OK)
- `✅ Server startup complete - Ready to accept requests`
- No `HaltServer: Worker failed to boot` errors
- No `❌ CRITICAL: REDIS_URL is required` errors

---

## Task 3: Verify Backend is Healthy

**Files:**
- None (verification)

**Step 1: Check container status**

```bash
docker-compose ps
```

Expected: `nj-backend` status `Up`

**Step 2: Test health endpoint**

```bash
curl https://api.nj.zexus.co/health
```

Expected: JSON response with `"status": "ok"`

**Step 3: Check CORS headers**

```bash
curl -I https://api.nj.zexus.co/api/auth/me -H "Origin: https://nj.zexus.co"
```

Expected headers:
```
Access-Control-Allow-Origin: https://nj.zexus.co
Access-Control-Allow-Credentials: true
```

---

## Task 4: Verify Login Works

**Files:**
- None (verification)

**Step 1: Test login in browser**

1. Open `https://nj.zexus.co/login`
2. Open DevTools → Console and Network tab
3. Enter credentials and submit

**Step 2: Verify successful login**

Expected:
- No CORS errors in console
- `/api/auth/login` returns 200 (not 502)
- Auth cookies set with `Domain=.zexus.co`
- Redirect to dashboard

**Step 3: Check backend logs for successful auth**

```bash
docker logs nj-backend --tail 20 | grep -i auth
```

---

## Environment Variables Checklist

Ensure `.env` on VPS has these (no REDIS_URL needed):

```bash
# Required
ENVIRONMENT=production
JWT_SECRET_KEY=<your-64-char-hex-key>
MONGO_URL=mongodb://navratna_admin:<password>@nj-mongodb:27017
DB_NAME=navratna_production

# CORS - critical for cross-subdomain
CORS_ORIGINS=https://nj.zexus.co,https://api.nj.zexus.co
COOKIE_DOMAIN=.zexus.co

# R2 Storage (for file uploads)
R2_ACCOUNT_ID=<your-account-id>
R2_ACCESS_KEY_ID=<your-access-key>
R2_SECRET_ACCESS_KEY=<your-secret-key>
R2_BUCKET_NAME=<your-bucket>
R2_PUBLIC_URL=<your-public-url>
```

---

## Verification Checklist

- [ ] `docker-compose ps` shows `nj-backend` status `Up`
- [ ] `docker logs nj-backend` shows successful startup
- [ ] `curl https://api.nj.zexus.co/health` returns 200
- [ ] Browser login works without CORS errors
- [ ] No "Worker failed to boot" errors in logs

---

## Troubleshooting

**If backend still crashes:**
1. Check full logs: `docker logs nj-backend --tail 100`
2. Look for other `❌ CRITICAL:` messages (JWT_SECRET_KEY, R2 credentials)
3. Verify all required env vars are set

**If CORS errors persist:**
1. Confirm backend is healthy first (502 = backend down)
2. Check `CORS_ORIGINS` matches exact origin from browser
3. Verify `COOKIE_DOMAIN=.zexus.co` (with leading dot)

**Rate Limiting Note:**
- In-memory rate limiting resets on container restart
- For small business app, this is acceptable
- If you grow to multiple server instances, consider adding Redis later
