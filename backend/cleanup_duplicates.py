"""
EMERGENCY SCRIPT: Clean up duplicate supplier returns
Same item (Entry E-67f771, Item I1) was returned 7 times!
"""
import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from datetime import datetime
import os

MONGODB_URL = os.getenv('MONGODB_URL', 'mongodb+srv://...')  # Will use from env

async def cleanup_duplicates():
    client = AsyncIOMotorClient(MONGODB_URL)
    db = client.navrang_db

    print("🔍 Finding duplicate returns...")

    # Find all returns for entry_id containing '67f771' and item_index 0
    returns = await db.supplier_returns.find({
        "entry_id": {"$regex": "67f771"},
        "item_index": 0,
        "deleted_at": None
    }).to_list(None)

    print(f"Found {len(returns)} returns for the same item!")

    if len(returns) <= 1:
        print("✅ No duplicates found, exiting.")
        return

    # Sort by created_at to keep the FIRST one
    returns.sort(key=lambda x: x.get('created_at', ''))

    # Keep the first, delete the rest
    keep = returns[0]
    duplicates = returns[1:]

    print(f"\n✅ KEEPING: {keep['id'][-6:]} (created: {keep.get('created_at', 'N/A')})")
    print(f"   Amount: {keep.get('fine_metal_returned')}g")

    print(f"\n🗑️ DELETING {len(duplicates)} DUPLICATES:")

    for dup in duplicates:
        print(f"   - {dup['id'][-6:]}: {dup.get('fine_metal_returned')}g (created: {dup.get('created_at', 'N/A')})")

        # Soft delete
        result = await db.supplier_returns.update_one(
            {"id": dup['id']},
            {"$set": {
                "deleted_at": datetime.utcnow().isoformat() + 'Z',
                "deleted_by": "system_cleanup_script",
                "deletion_reason": "Duplicate return - same entry and item"
            }}
        )

        if result.modified_count > 0:
            print(f"      ✅ Soft deleted")
        else:
            print(f"      ❌ Failed to delete")

    print(f"\n✅ Cleanup complete!")
    print(f"   Kept: 1 return")
    print(f"   Deleted: {len(duplicates)} duplicates")

    # Show summary
    print(f"\n📊 SUMMARY:")
    print(f"   Entry ID: E-{keep['entry_id'][-6:]}")
    print(f"   Item Index: {keep['item_index']}")
    print(f"   Fine Metal: {keep.get('fine_metal_returned')}g")
    print(f"   Supplier: {keep.get('supplier_name')}")

    # Close connection
    client.close()

if __name__ == "__main__":
    print("=" * 60)
    print("EMERGENCY: DUPLICATE RETURN CLEANUP")
    print("=" * 60)
    asyncio.run(cleanup_duplicates())
