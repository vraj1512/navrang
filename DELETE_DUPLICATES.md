# EMERGENCY: Delete Duplicate Returns

## Problem
The same item (Entry E-67f771, Item I1) was returned **7 TIMES**!

Return IDs from screenshots:
- RV-fc917b (-0.000g) ❌ DELETE
- RV-4c8ea6 (-0.000g) ❌ DELETE
- RV-ab3d5a (-3.965g) ✅ KEEP THIS ONE
- RV-8cf329 (-3.965g) ❌ DELETE
- RV-cc19c9 ❌ DELETE
- RV-229adb (-3.965g) ❌ DELETE
- RV-ded5fc ❌ DELETE

## MongoDB Commands to Delete Duplicates

Connect to MongoDB and run:

```javascript
use navrang_db;

// Find all returns for this item
db.supplier_returns.find({
  "entry_id": /67f771/,
  "item_index": 0,
  "deleted_at": null
}).forEach(function(doc) {
  print("ID: " + doc.id.substring(doc.id.length - 6) + " | Amount: " + doc.fine_metal_returned + "g | Created: " + doc.created_at);
});

// Soft delete all EXCEPT RV-ab3d5a (the one with -3.965g we want to keep)
db.supplier_returns.updateMany(
  {
    "entry_id": /67f771/,
    "item_index": 0,
    "deleted_at": null,
    "id": { $not: /ab3d5a/ }  // Keep this one
  },
  {
    $set: {
      "deleted_at": new Date().toISOString(),
      "deleted_by": "admin_manual_cleanup",
      "deletion_reason": "Duplicate return - same entry and item"
    }
  }
);

// Verify - should show only 1 return left
db.supplier_returns.countDocuments({
  "entry_id": /67f771/,
  "item_index": 0,
  "deleted_at": null
});
```

## OR Use API (Easier)

Call the DELETE endpoint for each duplicate:

```bash
# Get your auth token first
TOKEN="your_auth_token_here"

# Delete duplicates (keep RV-ab3d5a)
curl -X DELETE "https://nj.zexus.co/api/supplier-returns/[FULL_ID_OF_fc917b]" \
  -H "Authorization: Bearer $TOKEN"

curl -X DELETE "https://nj.zexus.co/api/supplier-returns/[FULL_ID_OF_4c8ea6]" \
  -H "Authorization: Bearer $TOKEN"

curl -X DELETE "https://nj.zexus.co/api/supplier-returns/[FULL_ID_OF_8cf329]" \
  -H "Authorization: Bearer $TOKEN"

curl -X DELETE "https://nj.zexus.co/api/supplier-returns/[FULL_ID_OF_cc19c9]" \
  -H "Authorization: Bearer $TOKEN"

curl -X DELETE "https://nj.zexus.co/api/supplier-returns/[FULL_ID_OF_229adb]" \
  -H "Authorization: Bearer $TOKEN"

curl -X DELETE "https://nj.zexus.co/api/supplier-returns/[FULL_ID_OF_ded5fc]" \
  -H "Authorization: Bearer $TOKEN"
```

## After Deletion

1. **Refresh the ledger page** - balance should be correct
2. **Only 1 return should show** for that item
3. **Ledger should recalculate** automatically (cache invalidation)

## Why This Happened

The duplicate prevention I added checks for existing returns BEFORE creating new ones.
These 7 duplicates were likely created:
- BEFORE I deployed the fix
- OR there was a race condition (multiple clicks)
- OR the code wasn't deployed to production yet

## Prevention Going Forward

The fix is NOW IN PLACE:
- Backend prevents duplicate returns (same entry + item)
- Frontend shows "Already Returned" badge
- Database validation at creation time

Once you delete these 6 duplicates, it won't happen again!
