# 🗑️ Purge Database via MongoDB Atlas (Web Interface)

**Easiest method** - No scripts needed, just use MongoDB Atlas website.

---

## 📋 Step-by-Step Instructions

### 1. Login to MongoDB Atlas

Go to: https://cloud.mongodb.com/

Login with your MongoDB Atlas account.

### 2. Navigate to Your Cluster

1. Click on **"Clusters"** in the left sidebar
2. Find your cluster (probably named something like `Cluster0`)
3. Click **"Browse Collections"**

### 3. Select Your Database

Look for database: **`navrang_jewellers`** (or your `DB_NAME` from `.env`)

Click on it to expand and see all collections.

### 4. Delete Collections One by One

For each collection you want to purge:

1. Click on the collection name (e.g., `customers`)
2. Click **"Delete All Documents"** button (trash icon at top)
3. Or use the **"Delete Collection"** option to remove entirely

### 5. Collections to Purge (Keep `users`!)

Delete these collections to clear all data:

- ✅ `approval_requests`
- ✅ `customer_debit_payments`
- ✅ `customer_debits`
- ✅ `customers`
- ✅ `installment_payments`
- ✅ `installment_plans`
- ✅ `installment_schedules`
- ✅ `jewellery_entries`
- ✅ `module_settings`
- ✅ `payment_reminders`
- ✅ `pending_approvals`
- ✅ `sales_entries`
- ✅ `settlements`
- ✅ `suppliers`

**⚠️ DO NOT DELETE:** `users` (your login accounts!)

---

## 🚀 Quick Alternative: Aggregation Pipeline Method

### Delete All Documents in a Collection (Faster)

1. Click on collection (e.g., `customers`)
2. Click **"Aggregation"** tab
3. Add stage: **`$match`** with `{}`
4. Add stage: **`$out`** with collection name: `_temp_delete`
5. Run the pipeline
6. Delete the `_temp_delete` collection

Or simply:

1. Click collection
2. Click the filter bar (top of documents)
3. Enter: `{}` (empty filter = all documents)
4. Click **"Find"**
5. Click **"Delete"** button
6. Confirm deletion

---

## 💡 Tips

### For Quick Full Purge

1. Go to **Database** → **Collections** tab
2. For each collection (except `users`):
   - Hover over collection name
   - Click the trash icon
   - Select **"Delete All Documents"**
   - Confirm

### To Backup First

1. Click **"..." (More Options)** next to cluster name
2. Select **"Take a Snapshot"** (if on paid plan)
3. Or use **"Export Data"** to download JSON files

### To See Document Counts

In the Collections view, you can see document counts next to each collection name:

```
customers (145)
suppliers (12)
jewellery_entries (3,421)
...
```

---

## ⚠️ Important Notes

- **No Undo:** Once deleted, data is gone (unless you have backups)
- **Users Protected:** Keep `users` collection for login access
- **Production Warning:** Be extremely careful if this is production database
- **Confirmation:** Atlas asks for confirmation before deleting

---

## 🔄 After Purging

Your database is now clean! The app will start with empty data:
- ✅ No customers
- ✅ No inventory
- ✅ No sales
- ✅ Users still work (can login)

You can now:
- Add new customers
- Create jewelry entries
- Test features with fresh data

---

## 📞 Need Help?

If you accidentally deleted `users` collection:

1. Create a new user via backend API:
```bash
curl -X POST http://localhost:8000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "username": "admin",
    "password": "your-password",
    "role": "admin"
  }'
```

2. Or restore from MongoDB Atlas backup (if available)

---

**This is the safest and easiest method!** No scripts, no command line, just point and click.
