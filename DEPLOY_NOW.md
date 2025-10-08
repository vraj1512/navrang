# NAVRATNA JEWELLERS - DEPLOYMENT GUIDE

Complete step-by-step instructions to deploy Module 1 in 15 minutes.

---

## PART 1: CLOUDFLARE R2 SETUP (5 min)

1. Go to cloudflare.com and create account
2. Navigate to R2 Storage in sidebar
3. Click "Create bucket" → name it "navratna-jewellers"
4. Go to Settings → Public Access → Click "Allow Access"
5. Copy the r2.dev URL (save to notepad)
6. Click "Manage R2 API Tokens" → "Create API token"
7. Name: "Navratna Production", Permissions: "Admin Read & Write"
8. Copy Access Key ID and Secret Access Key (SAVE THESE - won't show again!)
9. Copy your Account ID from dashboard URL

SAVE TO NOTEPAD:
- Account ID
- Access Key ID
- Secret Access Key  
- R2 Public URL

---

## PART 2: MONGODB ATLAS SETUP (5 min)

1. Go to mongodb.com/cloud/atlas
2. Sign up free → Click "Build a Database"
3. Choose M0 FREE tier → Select AWS → Choose closest region
4. Create database user: username "navratna_admin" + autogenerate password (SAVE IT!)
5. Network Access → Add IP "0.0.0.0/0" (allow all)
6. Click "Connect" → "Connect your application"
7. Copy connection string → Replace <password> with your saved password

SAVE TO NOTEPAD:
- MongoDB connection string (with password filled in)

---

## PART 3: GITHUB PUSH (2 min)

Run these commands in terminal:

cd /app
git init
git add .
git commit -m "Module 1 Complete"
git remote add origin https://github.com/YOUR_USERNAME/navratna-jewellers.git
git branch -M main
git push -u origin main

---

## PART 4: DEPLOY BACKEND ON RENDER (5 min)

1. Go to render.com/dashboard
2. Click "New +" → "Web Service"
3. Connect GitHub → Select "navratna-jewellers" repo
4. Configure:
   - Name: navratna-backend
   - Root Directory: backend
   - Runtime: Python 3
   - Build Command: pip install -r requirements.txt
   - Start Command: uvicorn server:app --host 0.0.0.0 --port $PORT
   - Instance: Starter ($7/month recommended)

5. Add Environment Variables (click "Add Environment Variable"):

MONGO_URL = [paste MongoDB connection string]
DB_NAME = navratna_production
CORS_ORIGINS = *
R2_ACCOUNT_ID = [paste Account ID]
R2_ACCESS_KEY_ID = [paste Access Key]
R2_SECRET_ACCESS_KEY = [paste Secret Key]
R2_BUCKET_NAME = navratna-jewellers
R2_PUBLIC_URL = [paste R2 public URL]

6. Click "Create Web Service"
7. Wait 5 minutes for deployment
8. Copy backend URL (save to notepad)
9. Test: Open [backend-url]/api/ - should show success message

---

## PART 5: DEPLOY FRONTEND ON RENDER (5 min)

1. In Render, click "New +" → "Static Site"
2. Select same GitHub repo: navratna-jewellers
3. Configure:
   - Name: navratna-frontend
   - Root Directory: frontend
   - Build Command: yarn install && yarn build
   - Publish Directory: build

4. Add Environment Variable:

REACT_APP_BACKEND_URL = [paste backend URL without trailing slash]

5. Click "Create Static Site"
6. Wait 5 minutes for deployment
7. Copy frontend URL

8. UPDATE BACKEND CORS:
   - Go back to backend service
   - Click "Environment"
   - Update CORS_ORIGINS to frontend URL
   - Save (will auto-redeploy)

---

## PART 6: TEST YOUR APP (5 min)

1. Open frontend URL in browser
2. Click "Supplier Master" → Add a test supplier
3. Click "Jewellery Entry" → Upload test image
4. Click "Ledger View" → View the entry and images
5. Check Cloudflare R2 dashboard to see uploaded images

SUCCESS! Your app is live!

---

## YOUR LIVE URLS

Frontend: https://navratna-frontend.onrender.com
Backend: https://navratna-backend.onrender.com

Cost: $7.15/month total

---

## TROUBLESHOOTING

Backend error → Check environment variables and MongoDB string
Frontend blank → Check REACT_APP_BACKEND_URL
CORS error → Update backend CORS_ORIGINS to match frontend URL
Images not uploading → Check R2 credentials

View logs in Render dashboard for each service.

---

CONGRATULATIONS! Module 1 is LIVE and ready for business use!
