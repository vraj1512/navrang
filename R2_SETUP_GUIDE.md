# Cloudflare R2 Integration - Setup Guide

## 🎯 What Changed?

Your Navratna Jewellers app now uses **Cloudflare R2** for image storage instead of local files. This means:

✅ **Images are stored in the cloud** (not on server)
✅ **No storage limits** (unlike local storage)
✅ **Works perfectly on Render.com** (or any hosting)
✅ **Zero egress fees** (save money on bandwidth)
✅ **Global CDN** (fast image loading worldwide)

---

## 📋 Setup Instructions (5 Minutes)

### Step 1: Create Cloudflare Account

1. Go to https://cloudflare.com
2. Sign up for free account
3. Verify your email

### Step 2: Create R2 Bucket

1. Login to Cloudflare Dashboard
2. Click **"R2"** in left sidebar
3. Click **"Create bucket"**
4. Enter bucket name: `navratna-jewellers` (or your choice)
5. Click **"Create bucket"**

### Step 3: Get API Token

1. In R2 page, click **"Manage R2 API Tokens"**
2. Click **"Create API token"**
3. **Token name**: `Navratna App`
4. **Permissions**: Select **"Object Read & Write"**
5. **Bucket scope**: Select your bucket (`navratna-jewellers`)
6. Click **"Create API Token"**
7. **SAVE THESE VALUES** (you won't see them again):
   - Access Key ID
   - Secret Access Key

### Step 4: Get Account ID

1. Still in Cloudflare Dashboard
2. Look at the URL or sidebar
3. Copy your **Account ID** (looks like: `abc123def456`)

### Step 5: Setup Public Access

**Option A: Using r2.dev (Quick, for testing)**
1. Go to your bucket settings
2. Click **"Settings"** tab
3. Scroll to **"Public Access"**
4. Click **"Allow Access"**
5. Copy the r2.dev URL (like: `https://your-bucket.abc123.r2.dev`)

**Option B: Custom Domain (Recommended for production)**
1. Go to your bucket
2. Click **"Settings"** → **"Custom Domains"**
3. Click **"Connect Domain"**
4. Enter your subdomain: `images.yourdomain.com`
5. Follow DNS setup instructions
6. Wait for SSL certificate (automatic)

---

## 🔧 Configure Your App

Open `/app/backend/.env` and replace these values:

```env
# Replace with YOUR values from Step 3 & 4
R2_ACCOUNT_ID=abc123def456
R2_ACCESS_KEY_ID=your_access_key_id_here
R2_SECRET_ACCESS_KEY=your_secret_access_key_here

# Your bucket name from Step 2
R2_BUCKET_NAME=navratna-jewellers

# Your public URL from Step 5
# Option A (r2.dev):
R2_PUBLIC_URL=https://navratna-jewellers.abc123def456.r2.dev

# Option B (custom domain):
# R2_PUBLIC_URL=https://images.yourdomain.com
```

**Save the file and restart backend:**
```bash
sudo supervisorctl restart backend
```

---

## ✅ Test It!

1. Go to your app: https://goldledger-app-2.preview.emergentagent.com
2. Add a supplier
3. Create a jewellery entry
4. Upload an image
5. Check if preview appears ✨
6. Go to Ledger and click "View Image" button

**If upload fails:**
- Check backend logs: `tail -f /var/log/supervisor/backend.err.log`
- Verify your R2 credentials are correct
- Make sure bucket name matches

---

## 💰 Cost Breakdown

### Cloudflare R2 Pricing:
- **Storage**: $0.015/GB/month (first 10GB free)
- **Operations**: 
  - Write: $4.50 per million (10k free/day)
  - Read: FREE (zero egress!)
- **Bandwidth**: FREE (zero egress fees!)

### Example for Your App:
- **1000 images** (10MB each) = 10GB storage
- **Cost**: ~$0.15/month (basically free!)
- With AWS S3 same usage = ~$9-15/month (egress fees)

**Render.com + R2 Total: ~$7.15/month** 🎉

---

## 🚀 Deployment to Render.com

### Backend (Web Service):

1. **Connect GitHub** to your Render account
2. **Create New Web Service**
3. **Build Command**: `pip install -r requirements.txt`
4. **Start Command**: `uvicorn server:app --host 0.0.0.0 --port $PORT`
5. **Environment Variables** (add in Render dashboard):
   ```
   MONGO_URL=<your-mongodb-atlas-url>
   DB_NAME=navratna_production
   R2_ACCOUNT_ID=<your-account-id>
   R2_ACCESS_KEY_ID=<your-access-key>
   R2_SECRET_ACCESS_KEY=<your-secret-key>
   R2_BUCKET_NAME=navratna-jewellers
   R2_PUBLIC_URL=<your-public-url>
   CORS_ORIGINS=https://your-frontend.onrender.com
   ```

### Frontend (Static Site):

1. **Create New Static Site** on Render
2. **Build Command**: `cd frontend && yarn install && yarn build`
3. **Publish Directory**: `frontend/build`
4. **Environment Variables**:
   ```
   REACT_APP_BACKEND_URL=https://your-backend.onrender.com
   ```

### MongoDB Atlas (Free):

1. Go to https://mongodb.com/cloud/atlas
2. Create free cluster (512MB)
3. Create database user
4. Whitelist all IPs (0.0.0.0/0)
5. Get connection string
6. Add to Render backend env vars

---

## 🔍 How It Works Now

### Before (Local Storage):
```
Upload → Save to /app/backend/uploads → Serve via /uploads/filename
❌ Problem: Files deleted on Render deployment
❌ Problem: Limited disk space
```

### After (Cloudflare R2):
```
Upload → Validate → Upload to R2 → Return public URL
✅ Images stored permanently in cloud
✅ Unlimited storage
✅ Fast global delivery via CDN
✅ Works on ANY hosting platform
```

### File Upload Flow:
1. User selects image in frontend
2. Frontend sends to `/api/upload`
3. Backend validates file (type, size, security)
4. Backend uploads to Cloudflare R2
5. Backend returns public URL
6. Frontend displays image from R2 URL

---

## 🛡️ Security Features

✅ **File Type Validation**: Only JPEG, PNG, WebP allowed
✅ **File Size Limit**: Maximum 10MB per image
✅ **Unique Filenames**: Prevents conflicts
✅ **Content-Type Checking**: Validates actual file content
✅ **Secure Credentials**: Stored in environment variables
✅ **API Token Scoping**: Limited to specific bucket

---

## 📊 Monitoring

### Check Upload Status:
```bash
# Backend logs
tail -f /var/log/supervisor/backend.err.log

# Check if R2 is configured
curl https://your-backend/api/
# Should say: "with Cloudflare R2 Storage"
```

### View Uploaded Files:
1. Go to Cloudflare Dashboard → R2
2. Click your bucket
3. See all uploaded images with metadata

### Check Storage Usage:
- Cloudflare Dashboard → R2 → Your Bucket → "Usage"
- Shows storage size, request counts, bandwidth

---

## 🐛 Troubleshooting

### "R2 is not configured" error:
➡️ You haven't added credentials to `.env` yet
➡️ Make sure to replace ALL placeholder values

### "Invalid endpoint" error:
➡️ Check R2_ACCOUNT_ID is correct (no spaces)
➡️ Format: `abc123def456` (just the ID, no URL)

### "Authentication failed" error:
➡️ Check R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY
➡️ Make sure API token has correct permissions
➡️ Verify bucket name matches exactly

### "File not found" error when viewing:
➡️ Check R2_PUBLIC_URL is correct
➡️ Make sure public access is enabled on bucket
➡️ Verify DNS if using custom domain

### Images upload but don't display:
➡️ Check CORS settings on R2 bucket
➡️ Make sure public access is enabled
➡️ Try accessing image URL directly in browser

---

## 🎓 Learn More

- **Cloudflare R2 Docs**: https://developers.cloudflare.com/r2/
- **R2 Pricing**: https://developers.cloudflare.com/r2/pricing/
- **boto3 Documentation**: https://boto3.amazonaws.com/v1/documentation/api/latest/index.html
- **FastAPI File Uploads**: https://fastapi.tiangolo.com/tutorial/request-files/

---

## ✨ Benefits Summary

| Feature | Local Storage | Cloudflare R2 |
|---------|--------------|---------------|
| **Storage Limit** | Server disk size | Unlimited |
| **Persistence** | ❌ Deleted on deploy | ✅ Permanent |
| **Speed** | Server location | 🚀 Global CDN |
| **Cost** | Included | ~$0.15/month |
| **Bandwidth** | Limited | ✅ Unlimited FREE |
| **Scalability** | ❌ Limited | ✅ Auto-scales |
| **Backup** | Manual | ✅ Automatic |

---

## 🎉 You're All Set!

Your app now uses professional cloud storage that will work perfectly on Render.com or any hosting platform!

**Next Steps:**
1. Add your R2 credentials to `.env`
2. Test image upload locally
3. Deploy to Render.com
4. Share with your father and staff! 💎✨

**Questions?** Check the troubleshooting section above or test locally first!
