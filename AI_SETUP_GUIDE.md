# 🤖 AI Features Setup Guide - Voice & OCR for Orders

This guide shows you how to enable **Voice Order Entry** and **Scan Order Form (OCR)** features in your Navrang ERP.

---

## 🎯 What AI Features Are Available?

1. **🎤 Voice Order Entry** - Speak order details in Gujarati/Hindi/English, AI automatically fills the order form
2. **📸 Scan Order Form (OCR)** - Take photo of handwritten/printed order form, AI extracts all details
3. **💎 Jewelry Detection** - AI identifies jewelry type from photos

---

## 🔑 Step 1: Get API Keys

You need **at least ONE** of these providers:

### Option A: OpenAI (Recommended)
✅ **Best for:** Voice (Whisper) + Vision (GPT-4 Vision)
✅ **Languages:** Gujarati, Hindi, English (excellent)
✅ **Cost:** ~$0.006/minute for voice, ~$0.01/image

**How to get OpenAI API key:**
1. Go to: https://platform.openai.com/api-keys
2. Sign up or login
3. Click "Create new secret key"
4. Copy the key (starts with `sk-...`)
5. **Important:** Add credit to your account at https://platform.openai.com/account/billing

### Option B: Google Cloud (Alternative)
✅ **Best for:** Voice (Speech-to-Text) + Vision (Gemini)
✅ **Languages:** Gujarati, Hindi, English (good)
✅ **Cost:** ~$0.006/minute for voice, ~$0.0025/image

**How to get Google credentials:**
1. Go to: https://console.cloud.google.com
2. Create a new project (e.g., "NavrangERP")
3. Enable these APIs:
   - Cloud Speech-to-Text API
   - Gemini API (for vision)
4. Go to "Credentials" → "Create Credentials" → "Service Account"
5. Download the JSON file (this is your credentials)

---

## ⚙️ Step 2: Add API Keys to Backend

### For OpenAI:

1. Open your backend `.env` file:
   ```bash
   nano /home/user/navrang/backend/.env
   ```

2. Add this line (replace with your actual key):
   ```env
   OPENAI_API_KEY=sk-your-actual-api-key-here
   ```

3. Save and exit (Ctrl+X, then Y, then Enter)

### For Google Cloud:

1. Upload the credentials JSON file to your server:
   ```bash
   # Upload to: /home/user/navrang/backend/google-credentials.json
   ```

2. Open your backend `.env` file:
   ```bash
   nano /home/user/navrang/backend/.env
   ```

3. Add this line:
   ```env
   GOOGLE_APPLICATION_CREDENTIALS=/home/user/navrang/backend/google-credentials.json
   ```

4. Save and exit

---

## 🚀 Step 3: Configure AI Provider

Edit `/home/user/navrang/backend/app/config/ai_config.py`:

```python
class AIConfig:
    # Set your preferred provider
    VOICE_PROVIDER = "openai"  # or "google"
    VISION_PROVIDER = "openai"  # or "google"

    # OpenAI settings
    OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")

    # Google settings
    GOOGLE_CREDENTIALS_PATH = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
```

---

## 🔄 Step 4: Restart Backend

After adding API keys:

```bash
cd /home/user/navrang/backend

# Stop current backend (if running)
pkill -f uvicorn

# Start backend
python3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

---

## ✅ Step 5: Test It Works!

### Test Voice Order Entry:
1. Open your app → Orders → Voice Order
2. Click microphone icon
3. Speak: "Rakeshbhai Patel માટે 22K ના 50 gram mangalsutra બનાવવાનું છે. Phone 9876543210"
4. AI should automatically fill the form!

### Test Scan Order Form:
1. Orders → Scan Order
2. Take photo of order form
3. AI extracts customer name, items, delivery date, etc.

---

## 💰 Cost Estimates

### Voice Order Entry:
- Average order voice: 30 seconds
- Cost per order: **~₹0.15** (OpenAI) or **~₹0.15** (Google)
- 1000 orders/month: **~₹150/month**

### Scan Order Form:
- Cost per scan: **~₹0.80** (OpenAI) or **~₹0.20** (Google)
- 1000 scans/month: **~₹800/month** (OpenAI) or **~₹200/month** (Google)

**Tip:** Start with Google Cloud - they give $300 free credit for 90 days!

---

## 🐛 Troubleshooting

### "Voice not working" or "Scan not working"

1. **Check API key is set:**
   ```bash
   # In backend folder:
   cat .env | grep OPENAI_API_KEY
   # OR
   cat .env | grep GOOGLE_APPLICATION_CREDENTIALS
   ```

2. **Check backend logs:**
   ```bash
   # Look for errors:
   tail -f /home/user/navrang/backend/backend.log
   ```

3. **Test API connection:**
   ```bash
   # Visit in browser:
   https://api.nj.zexus.co/api/ai/config
   ```

   Should show:
   ```json
   {
     "voice_provider": "openai",
     "vision_provider": "openai",
     "openai_configured": true,
     "google_configured": false
   }
   ```

### "Insufficient quota" error

- **OpenAI:** Add credit at https://platform.openai.com/account/billing
- **Google:** Check billing is enabled at https://console.cloud.google.com/billing

### "Permission denied" error

- Make sure the service account has correct permissions
- For Google: Enable "Speech-to-Text API" and "Gemini API"

---

## 🎉 You're Done!

Voice and OCR are now working! Your staff can:
- 🎤 Speak orders instead of typing
- 📸 Scan order forms instead of manual entry
- 💎 Let AI detect jewelry types automatically

**Questions?** Check backend logs or test the `/api/ai/config` endpoint to see what's configured.

---

## 📋 Quick Reference

| Feature | Endpoint | Method |
|---------|----------|--------|
| Voice transcribe | `/api/ai/voice/transcribe` | POST |
| Voice extract order | `/api/ai/voice/extract-order` | POST |
| Scan order form | `/api/ai/vision/scan-order` | POST |
| Detect jewelry | `/api/ai/vision/detect-jewelry` | POST |
| Get config | `/api/ai/config` | GET |

**API Base URL:** `https://api.nj.zexus.co` (or your backend URL)
