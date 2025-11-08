# SENTRY SETUP GUIDE

## ✅ Sentry SDK Installed Successfully!

The Sentry error monitoring SDK has been installed and configured in your backend.

---

## 📋 SETUP STEPS

### 1. Get Your Sentry DSN

1. Log in to your Sentry account at https://sentry.io
2. Go to your project (you should have created one during signup)
3. Navigate to **Settings** → **Projects** → **[Your Project]** → **Client Keys (DSN)**
4. Copy your **DSN** - it looks like:
   ```
   https://abc123def456@o123456.ingest.us.sentry.io/789012
   ```

### 2. Add DSN to Render Environment Variables

1. Go to your Render dashboard: https://dashboard.render.com
2. Click on your backend service: **navratna-backend**
3. Go to **Environment** tab
4. Click **Add Environment Variable**
5. Add the following:
   ```
   Key: SENTRY_DSN
   Value: <paste your DSN here>
   ```
6. **OPTIONAL** - Also add:
   ```
   Key: ENVIRONMENT
   Value: production
   ```
7. Click **Save Changes**

### 3. Deploy

Render will automatically redeploy your backend with Sentry enabled.

---

## ✅ WHAT SENTRY DOES

Once configured, Sentry will:

- **Automatically catch all unhandled errors** in your backend
- **Send you email alerts** when errors occur
- **Track error frequency** and affected users
- **Capture full stack traces** for debugging
- **Monitor API performance** (10% sampling)
- **No code changes needed** - it's already integrated!

---

## 🧪 TEST SENTRY (Optional)

After setup, you can test Sentry by triggering an intentional error:

1. Visit: `https://api.nj.zexus.co/api/sentry-debug`
2. This will trigger a test error
3. Check your Sentry dashboard - you should see the error appear within seconds!

**Note:** This test endpoint will be automatically created when Sentry is active.

---

## 📊 SENTRY DASHBOARD

After setup, access your dashboard at:
https://sentry.io/organizations/[your-org]/issues/

You'll see:
- **Error logs** with full stack traces
- **Performance metrics** for API endpoints
- **Error trends** over time
- **Email/Slack alerts** (configure in Settings)

---

## 💰 COST

**FREE TIER:**
- 5,000 errors/month
- 10,000 performance transactions/month
- 1 user
- **Perfect for your app!**

When you exceed limits, Sentry just stops collecting data (no charges unless you upgrade).

---

## 🔒 PRIVACY & SECURITY

Sentry configuration includes:
- ✅ `send_default_pii=False` - Personal data NOT sent automatically
- ✅ Stack traces and error messages ARE captured (needed for debugging)
- ✅ Database connection strings and secrets are automatically filtered
- ✅ Password fields are automatically scrubbed

**Safe to use in production!**

---

## 🎯 NEXT STEPS

1. ✅ Get your DSN from Sentry dashboard
2. ✅ Add SENTRY_DSN to Render environment variables
3. ✅ Wait for automatic redeployment
4. ✅ Check Sentry dashboard for errors (hopefully none!)

**That's it! You now have enterprise-grade error monitoring for FREE!**

---

**Questions?** Check Sentry docs: https://docs.sentry.io/platforms/python/integrations/fastapi/
