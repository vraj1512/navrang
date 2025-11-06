# OneSignal Setup Guide for Navrang Jewellers

## What You Need to Do

### Step 1: Get Your OneSignal App ID

1. Go to https://dashboard.onesignal.com
2. Click on your app "Navrang Jewellers" (or whatever you named it)
3. Go to **Settings** → **Keys & IDs**
4. Copy your **App ID** (looks like: `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`)

### Step 2: Configure OneSignal in Dashboard

Since you mentioned you already created the app:

1. In OneSignal Dashboard, choose **"For typical websites"** (Option 1)
2. Follow the setup wizard:
   - **Site Name**: Navrang Jewellers
   - **Site URL**: https://nj.zexus.co
   - **Auto Resubscribe (HTTPS)**: ON
   - **Default Notification Icon**: Upload your logo192.png
   - **Welcome Notification**: You can customize or skip this

3. In **Configuration** tab:
   - Choose **Typical Site**
   - Label: "Navrang Jewellers"
   - Click **Save**

### Step 3: Add App ID to Render Environment Variables

1. Go to Render Dashboard: https://dashboard.render.com
2. Find your **FRONTEND** service (navrang-frontend or similar)
3. Go to **Environment** tab
4. Click **Add Environment Variable**
5. Add:
   - **Key**: `REACT_APP_ONESIGNAL_APP_ID`
   - **Value**: `your-app-id-from-step-1`
6. Click **Save Changes**
7. Render will auto-redeploy your frontend

### Step 4: Test Notifications

After redeployment:

1. Go to https://nj.zexus.co
2. Login as admin
3. You should see a OneSignal permission prompt
4. Click **Allow** when prompted
5. Go to Dashboard - you should see "Enable Push Notifications" button
6. Click it - should say "Notifications enabled!"

### Step 5: Send Test Notification from OneSignal Dashboard

1. In OneSignal Dashboard → **Messages** → **Push**
2. Click **New Push**
3. **Audience**: Target all subscribed users
4. **Message**:
   - Title: Test Notification
   - Message: This is a test from OneSignal!
5. Click **Send**
6. You should receive the notification even if browser is closed!

## Features Implemented

✅ **OneSignal SDK** integrated in index.html
✅ **Auto-initialization** when app loads
✅ **User role tagging** for targeted notifications
✅ **Permission request** with user-friendly prompts
✅ **Test notification button** in Dashboard

## How to Send Notifications (For Future)

### From OneSignal Dashboard:
1. Go to **Messages** → **New Push**
2. Target by:
   - All users
   - Specific roles (admin, staff, karigar)
   - Specific user IDs
3. Customize message and send

### Programmatically (Future Enhancement):
We can add server-side code to send notifications automatically when:
- New approval pending (notify admins)
- Payment due (notify admins/staff)
- Entry approved/rejected (notify submitter)

This requires OneSignal REST API integration in the backend.

## Troubleshooting

**Issue**: "OneSignal App ID not configured" warning in console
**Solution**: Make sure REACT_APP_ONESIGNAL_APP_ID is set in Render environment variables

**Issue**: Permission prompt doesn't show
**Solution**:
- Clear browser cache
- Try in incognito mode
- Check if site is HTTPS (required for push notifications)

**Issue**: Notifications don't work
**Solution**:
- Check browser console for errors
- Ensure you clicked "Allow" on permission prompt
- Check OneSignal Dashboard → Audience to see if user is subscribed

## Browser Support

✅ Chrome/Edge (Desktop & Mobile)
✅ Firefox (Desktop & Mobile)
✅ Safari (Desktop & Mobile - iOS 16.4+)
✅ Opera
✅ Samsung Internet

## Next Steps

Once basic notifications work, we can implement:
1. Automatic notifications for new approvals
2. Payment reminder notifications
3. Custom notification sounds
4. Notification action buttons (Approve/Reject directly from notification)
5. Server-side integration for automatic triggers
