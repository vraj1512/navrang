# 🗑️ Database Purge Tool

Safe MongoDB database clearing tool for Navrang Jewellers app with automatic backups.

## ⚠️ IMPORTANT WARNINGS

- **THIS DELETES DATA PERMANENTLY** (backups are created, but restore is manual)
- **Users collection is PROTECTED** - Your login accounts won't be deleted
- **Always creates backups** before purging (stored in `backend/backups/`)
- **Use only for development/testing** - Be extremely careful in production!

---

## 🚀 Quick Start

### Option 1: Interactive Menu (Recommended)

```bash
cd backend
python purge_database.py
```

This will show you:
- Current database status (document counts)
- Interactive menu with options
- Confirmation before deleting anything
- Automatic backup creation

### Option 2: Command Line (Advanced)

See "Advanced Usage" section below.

---

## 📋 What Gets Purged?

The script can clear these collections:

| Collection                  | Description                                    |
|-----------------------------|------------------------------------------------|
| `customers`                 | Customer records                               |
| `suppliers`                 | Supplier records                               |
| `jewellery_entries`         | Gold/silver jewelry inventory                  |
| `sales_entries`             | Sales transactions                             |
| `settlements`               | Supplier settlements                           |
| `installment_plans`         | Customer installment plans                     |
| `installment_payments`      | Installment payment records                    |
| `installment_schedules`     | Installment schedule data                      |
| `customer_debits`           | Pending bills/receivables                      |
| `customer_debit_payments`   | Pending bill payment records                   |
| `payment_reminders`         | Payment reminder data                          |
| `approval_requests`         | Admin approval requests                        |
| `pending_approvals`         | Pending approval queue                         |
| `module_settings`           | App settings and configurations                |

**PROTECTED:** `users` collection is NEVER deleted (your login accounts are safe)

---

## 🎯 Common Use Cases

### 1. Clear Test Data After Testing Features

```bash
cd backend
python purge_database.py
# Select option 1: Purge ALL collections
# Confirm with: YES
```

**Result:** All test customers, invoices, payments cleared. Users remain.

### 2. Clear Only Customer Data

```bash
cd backend
python purge_database.py
# Select option 2: Purge specific collections
# Enter: customers,customer_debits,customer_debit_payments,installment_plans,installment_payments,installment_schedules
# Confirm with: YES
```

**Result:** All customer-related data cleared. Inventory and suppliers remain.

### 3. Clear Only Inventory

```bash
cd backend
python purge_database.py
# Select option 2: Purge specific collections
# Enter: jewellery_entries,sales_entries
# Confirm with: YES
```

**Result:** Jewelry entries and sales cleared. Customers remain.

### 4. Check Database Status (No Deletion)

```bash
cd backend
python purge_database.py
# Select option 3: View collection counts
```

**Result:** Shows document counts for all collections. Nothing deleted.

---

## 📦 Backups

### Automatic Backups

Every purge operation automatically creates a backup:

```
backend/backups/
  └── backup_20251107_154530/
      ├── customers.json
      ├── suppliers.json
      ├── jewellery_entries.json
      ├── sales_entries.json
      └── ... (all other collections)
```

Backups are named with timestamp: `backup_YYYYMMDD_HHMMSS`

### Restoring from Backup

To restore data from a backup (manual process):

```bash
cd backend/backups/backup_20251107_154530

# Restore customers collection
mongoimport --uri="$MONGO_URL" --db=$DB_NAME --collection=customers --file=customers.json --jsonArray

# Restore all collections
for file in *.json; do
  collection="${file%.json}"
  mongoimport --uri="$MONGO_URL" --db=$DB_NAME --collection="$collection" --file="$file" --jsonArray
done
```

---

## 🛡️ Safety Features

1. **Confirmation Required:** Must type `YES` (uppercase) to confirm purge
2. **Automatic Backups:** All data backed up before deletion
3. **Users Protected:** User accounts never deleted
4. **Status Display:** Shows what will be deleted before confirming
5. **Document Counts:** See exactly how much data will be affected

---

## ⚙️ Advanced Usage

### Quick Purge All (No Menu)

Create a file `backend/quick_purge_all.py`:

```python
#!/usr/bin/env python3
import asyncio
from purge_database import purge_all_collections, client

async def main():
    await purge_all_collections(create_backup=True)
    client.close()

if __name__ == "__main__":
    asyncio.run(main())
```

Run: `python quick_purge_all.py`

### Purge Specific Without Menu

Create a file `backend/quick_purge_customers.py`:

```python
#!/usr/bin/env python3
import asyncio
from purge_database import purge_specific_collections, client

async def main():
    collections_to_purge = [
        'customers',
        'customer_debits',
        'customer_debit_payments',
        'installment_plans',
        'installment_payments',
        'installment_schedules'
    ]
    await purge_specific_collections(collections_to_purge, create_backup=True)
    client.close()

if __name__ == "__main__":
    asyncio.run(main())
```

Run: `python quick_purge_customers.py`

---

## 🚨 Troubleshooting

### Error: "MONGO_URL not set"

Make sure your `.env` file exists in the `backend/` directory with:
```
MONGO_URL=mongodb+srv://username:password@cluster.mongodb.net/
DB_NAME=navrang_jewellers
```

### Error: "Module not found: motor"

Install dependencies:
```bash
cd backend
pip install motor pymongo python-dotenv
```

### Backup Directory Full

Old backups can be safely deleted:
```bash
cd backend/backups
rm -rf backup_20251107_*  # Delete old backups
```

---

## 💡 Tips

1. **Development:** Purge regularly to test with fresh data
2. **Testing:** Create test data → Test features → Purge → Repeat
3. **Production:** **NEVER** run purge on production database!
4. **Backups:** Keep important backups, delete old ones to save space
5. **Users:** If you need to reset users, manually delete from MongoDB Atlas

---

## 📞 Need Help?

- Check document counts first (Option 3)
- Start with specific collections before purging all
- Keep at least one recent backup
- Test restore process before relying on backups

---

**Remember:** This tool is for development/testing only. In production, always:
- Create manual backups via MongoDB Atlas
- Test restore process
- Have approval from team lead
- Consider archiving instead of deleting
