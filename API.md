# Navrang Jewellers API Documentation

> Quick reference for troubleshooting and admin tasks. All endpoints require `/api` prefix.
> Example: `GET /api/health` or `DELETE /api/notifications/reset`

---

## Table of Contents

1. [Health & System Status](#1-health--system-status)
2. [Notifications & Reminders](#2-notifications--reminders)
3. [Data Cleanup & Purge](#3-data-cleanup--purge)
4. [User Management](#4-user-management)
5. [Approvals](#5-approvals)
6. [File & Image Management](#6-file--image-management)
7. [Exports & Reports](#7-exports--reports)

---

## How to Call APIs

### From Browser Console (Easiest)
When logged in as admin, open browser console (F12) and run:

```javascript
// GET request
fetch('/api/health').then(r => r.json()).then(console.log)

// DELETE request
fetch('/api/notifications/reset', { method: 'DELETE', credentials: 'include' })
  .then(r => r.json()).then(console.log)

// POST request
fetch('/api/notifications/trigger-refresh', { method: 'POST', credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

### From Swagger UI (API Docs)
Visit: `https://your-backend-url/api/docs`

---

## 1. Health & System Status

### Check if Server is Running

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/ping` | No |

**Response:**
```json
{ "pong": true, "timestamp": "2024-01-15T10:30:00+05:30" }
```

**Browser:**
```javascript
fetch('/api/ping').then(r => r.json()).then(console.log)
```

---

### Basic Health Check

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/health` | No |

**What it checks:** MongoDB connection, Redis connection

**Response:**
```json
{
  "status": "healthy",
  "timestamp": "2024-01-15T10:30:00+05:30",
  "services": {
    "mongodb": "healthy",
    "redis": "healthy"
  }
}
```

**Browser:**
```javascript
fetch('/api/health').then(r => r.json()).then(console.log)
```

---

### Detailed Health Check (with metrics)

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/health/detailed` | Yes |

**What it shows:** User count, customer count, supplier count, service status, version

**Response:**
```json
{
  "status": "healthy",
  "version": "abc123",
  "services": {
    "mongodb": { "status": "healthy" },
    "redis": { "status": "healthy" },
    "r2_storage": { "status": "configured" }
  },
  "metrics": {
    "users": 5,
    "active_customers": 120,
    "active_suppliers": 45
  }
}
```

**Browser:**
```javascript
fetch('/api/health/detailed', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

### Get App Version

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/health/version` | No |

**Browser:**
```javascript
fetch('/api/health/version').then(r => r.json()).then(console.log)
```

---

## 2. Notifications & Reminders

### Reset All Notifications (Clear Old Data)

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| DELETE | `/api/notifications/reset` | Admin Only |

**What it does:**
- Clears all payment reminders (scheduler will regenerate fresh ones)
- Clears all order reminders
- Optionally clears processed approvals (approved/rejected)

**Query Parameters:**
| Parameter | Default | Description |
|-----------|---------|-------------|
| `clear_reminders` | true | Clear payment reminders |
| `clear_order_reminders` | true | Clear order reminders |
| `clear_approvals` | false | Clear approved/rejected approvals |

**Browser - Basic Reset:**
```javascript
fetch('/api/notifications/reset', { method: 'DELETE', credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

**Browser - Full Reset (including old approvals):**
```javascript
fetch('/api/notifications/reset?clear_approvals=true', { 
  method: 'DELETE', 
  credentials: 'include' 
}).then(r => r.json()).then(console.log)
```

**Response:**
```json
{
  "success": true,
  "message": "Notifications reset successfully. Scheduler will regenerate fresh reminders.",
  "deleted": {
    "payment_reminders_deleted": 25,
    "order_reminders_deleted": 10,
    "approvals_deleted": 5
  }
}
```

---

### Trigger Notification Refresh (Regenerate Now)

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| POST | `/api/notifications/trigger-refresh` | Admin Only |

**What it does:**
- Manually runs the scheduler jobs to create fresh notifications immediately
- Creates payment reminders for upcoming dues
- Creates order-related alerts (production start, delivery tomorrow, low advance)

**Browser:**
```javascript
fetch('/api/notifications/trigger-refresh', { 
  method: 'POST', 
  credentials: 'include' 
}).then(r => r.json()).then(console.log)
```

**Response:**
```json
{
  "success": true,
  "message": "Notification jobs triggered successfully",
  "jobs": {
    "payment_reminders": "triggered",
    "order_reminders": "triggered"
  }
}
```

---

### Get All Notifications

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/notifications` | Admin/Staff |

**Browser:**
```javascript
fetch('/api/notifications', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

## 3. Data Cleanup & Purge

### Verify Data Integrity (Find Problems)

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/verify/data-integrity` | Admin Only |

**What it checks:**
- Orphaned jewellery entries (supplier deleted)
- Orphaned settlements
- Orphaned approvals
- Ledger discrepancies

**Browser:**
```javascript
fetch('/api/verify/data-integrity', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

**Response:**
```json
{
  "orphaned_entries": [],
  "orphaned_settlements": [],
  "orphaned_approvals": [],
  "ledger_discrepancies": [],
  "total_issues": 0
}
```

---

### Purge Supplier Data (Permanent Delete)

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| DELETE | `/api/purge/supplier/{supplier_id}` | Admin Only |

**Requirements:**
- Supplier must have ZERO balance (0g fine, Rs.0 cash)

**What it deletes:**
- All jewellery entries
- All voucher images
- All settlements
- All pending approvals
- All related images from R2

**Browser:**
```javascript
fetch('/api/purge/supplier/SUPPLIER_ID_HERE', { 
  method: 'DELETE', 
  credentials: 'include' 
}).then(r => r.json()).then(console.log)
```

---

### Cleanup Rejected Approvals

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| DELETE | `/api/purge/rejected-approvals` | Admin Only |

**What it does:**
- Deletes all rejected approval records
- Cleans up associated images from R2 storage

**Browser:**
```javascript
fetch('/api/purge/rejected-approvals', { 
  method: 'DELETE', 
  credentials: 'include' 
}).then(r => r.json()).then(console.log)
```

---

## 4. User Management

### Reset User Password

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| POST | `/api/users/{user_id}/reset-password` | Admin Only |

**Body:**
```json
{ "new_password": "newpassword123" }
```

**Browser:**
```javascript
fetch('/api/users/USER_ID_HERE/reset-password', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ new_password: 'newpassword123' })
}).then(r => r.json()).then(console.log)
```

---

### Enable/Disable User Account

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| POST | `/api/users/{user_id}/toggle-active` | Admin Only |

**Browser:**
```javascript
fetch('/api/users/USER_ID_HERE/toggle-active', {
  method: 'POST',
  credentials: 'include'
}).then(r => r.json()).then(console.log)
```

---

### Get All Users

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/users` | Admin Only |

**Browser:**
```javascript
fetch('/api/users', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

### Delete User (Soft Delete)

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| DELETE | `/api/users/{user_id}` | Admin Only |

**Browser:**
```javascript
fetch('/api/users/USER_ID_HERE', { 
  method: 'DELETE', 
  credentials: 'include' 
}).then(r => r.json()).then(console.log)
```

---

### Restore Deleted User

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| POST | `/api/users/{user_id}/restore` | Admin Only |

**Browser:**
```javascript
fetch('/api/users/USER_ID_HERE/restore', { 
  method: 'POST', 
  credentials: 'include' 
}).then(r => r.json()).then(console.log)
```

---

## 5. Approvals

### Get Pending Approvals Count

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/approvals/count` | Admin/Staff |

**Browser:**
```javascript
fetch('/api/approvals/count', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

### Get All Approvals

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/approvals` | Admin Only |

**Query Parameters:**
| Parameter | Description |
|-----------|-------------|
| `status` | Filter by: pending, approved, rejected |
| `page` | Page number (default: 1) |
| `page_size` | Items per page (default: 50) |

**Browser:**
```javascript
fetch('/api/approvals?status=pending', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

### Approve Entry

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| POST | `/api/approvals/{approval_id}/approve` | Admin Only |

**Browser:**
```javascript
fetch('/api/approvals/APPROVAL_ID_HERE/approve', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({})
}).then(r => r.json()).then(console.log)
```

---

### Reject Entry

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| POST | `/api/approvals/{approval_id}/reject` | Admin Only |

**Body:**
```json
{ "reason": "Weight mismatch" }
```

**Browser:**
```javascript
fetch('/api/approvals/APPROVAL_ID_HERE/reject', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ reason: 'Weight mismatch' })
}).then(r => r.json()).then(console.log)
```

---

### Bulk Approve

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| POST | `/api/approvals/bulk-approve` | Admin Only |

**Body:**
```json
["approval_id_1", "approval_id_2", "approval_id_3"]
```

**Browser:**
```javascript
fetch('/api/approvals/bulk-approve', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(['id1', 'id2', 'id3'])
}).then(r => r.json()).then(console.log)
```

---

## 6. File & Image Management

### List All R2 Images

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/r2-images` | Admin Only |

**What it shows:**
- All images in R2 storage
- Which ones are linked to records
- Which ones are orphaned (can be deleted)

**Browser:**
```javascript
fetch('/api/r2-images', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

### Delete Specific R2 Image

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| DELETE | `/api/r2-images/{image_key}` | Admin Only |

**Browser:**
```javascript
fetch('/api/r2-images/vouchers/image123.jpg', { 
  method: 'DELETE', 
  credentials: 'include' 
}).then(r => r.json()).then(console.log)
```

---

## 7. Exports & Reports

### Export Ledger to CSV

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/exports/ledger/csv` | Admin Only |

**Browser:** Opens download directly
```javascript
window.open('/api/exports/ledger/csv', '_blank')
```

---

### Export Ledger to Excel

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/exports/ledger/excel` | Admin Only |

**Browser:**
```javascript
window.open('/api/exports/ledger/excel', '_blank')
```

---

### Export Customers to CSV

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/exports/customers/csv` | Admin Only |

**Browser:**
```javascript
window.open('/api/exports/customers/csv', '_blank')
```

---

### Get Monthly Summary Report

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/reports/monthly-summary` | Admin/Staff |

**Query Parameters:**
| Parameter | Description |
|-----------|-------------|
| `month` | Month (1-12) |
| `year` | Year (e.g., 2024) |

**Browser:**
```javascript
fetch('/api/reports/monthly-summary?month=1&year=2024', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

### Get Overdue Summary

| Method | Endpoint | Auth Required |
|--------|----------|---------------|
| GET | `/api/reports/overdue-summary` | Admin/Staff |

**Browser:**
```javascript
fetch('/api/reports/overdue-summary', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

## Quick Troubleshooting Guide

### Problem: Notifications are stale/old

**Solution:** Reset and refresh notifications
```javascript
// Step 1: Clear old notifications
await fetch('/api/notifications/reset', { method: 'DELETE', credentials: 'include' })
  .then(r => r.json())

// Step 2: Generate fresh notifications
await fetch('/api/notifications/trigger-refresh', { method: 'POST', credentials: 'include' })
  .then(r => r.json())

// Step 3: Refresh the page
location.reload()
```

---

### Problem: App seems slow or unhealthy

**Solution:** Check health status
```javascript
fetch('/api/health/detailed', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

### Problem: User forgot password

**Solution:** Reset their password
```javascript
// First get user list to find user_id
const users = await fetch('/api/users', { credentials: 'include' }).then(r => r.json())
console.log(users)

// Then reset password
fetch('/api/users/USER_ID/reset-password', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ new_password: 'newpassword123' })
}).then(r => r.json()).then(console.log)
```

---

### Problem: Data integrity issues suspected

**Solution:** Run integrity check
```javascript
fetch('/api/verify/data-integrity', { credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

### Problem: Too many rejected approvals cluttering the system

**Solution:** Cleanup rejected approvals
```javascript
fetch('/api/purge/rejected-approvals', { method: 'DELETE', credentials: 'include' })
  .then(r => r.json()).then(console.log)
```

---

## Render Deployment Notes

### Restart Backend on Render
1. Go to Render Dashboard
2. Select your backend service
3. Click "Manual Deploy" > "Deploy latest commit"
   OR click "Restart" button

### Check Logs on Render
1. Go to Render Dashboard
2. Select your service
3. Click "Logs" tab

### Environment Variables
Check these are set correctly in Render:
- `MONGODB_URL`
- `JWT_SECRET`
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`
- `REDIS_URL` (optional)
- `ONESIGNAL_APP_ID`, `ONESIGNAL_API_KEY` (for push notifications)

---

*Last updated: 2024*
