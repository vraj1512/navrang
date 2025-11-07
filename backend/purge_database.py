#!/usr/bin/env python3
"""
MongoDB Database Purge Script
Safely clear collections from the Navrang Jewellers database
"""

import asyncio
import os
from pathlib import Path
from datetime import datetime
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
import json

# Load environment
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# All collections in the database
ALL_COLLECTIONS = [
    'approval_requests',
    'customer_debit_payments',
    'customer_debits',
    'customers',
    'installment_payments',
    'installment_plans',
    'installment_schedules',
    'jewellery_entries',
    'module_settings',
    'payment_reminders',
    'pending_approvals',
    'sales_entries',
    'settlements',
    'suppliers',
    # 'users' - EXCLUDED for safety (we don't want to delete users accidentally)
]


async def backup_collection(collection_name: str, backup_dir: Path):
    """Create a JSON backup of a collection before purging"""
    try:
        collection = db[collection_name]
        documents = await collection.find().to_list(length=None)

        # Convert ObjectId to string for JSON serialization
        for doc in documents:
            if '_id' in doc:
                doc['_id'] = str(doc['_id'])

        backup_file = backup_dir / f"{collection_name}.json"
        with open(backup_file, 'w') as f:
            json.dump(documents, f, indent=2, default=str)

        print(f"  ✅ Backed up {len(documents)} documents from '{collection_name}' to {backup_file}")
        return len(documents)
    except Exception as e:
        print(f"  ❌ Error backing up '{collection_name}': {e}")
        return 0


async def purge_collection(collection_name: str):
    """Delete all documents from a collection"""
    try:
        collection = db[collection_name]
        result = await collection.delete_many({})
        print(f"  ✅ Deleted {result.deleted_count} documents from '{collection_name}'")
        return result.deleted_count
    except Exception as e:
        print(f"  ❌ Error purging '{collection_name}': {e}")
        return 0


async def count_documents():
    """Count documents in all collections"""
    print("\n📊 Current Database Status:")
    print("=" * 60)

    total = 0
    for collection_name in ALL_COLLECTIONS:
        collection = db[collection_name]
        count = await collection.count_documents({})
        if count > 0:
            print(f"  {collection_name:<30} {count:>10} documents")
            total += count

    # Also check users (but don't include in purge)
    users_count = await db.users.count_documents({})
    print(f"\n  {'users (PROTECTED)':<30} {users_count:>10} documents")

    print("=" * 60)
    print(f"  {'TOTAL (excl. users)':<30} {total:>10} documents\n")

    return total


async def purge_all_collections(create_backup=True):
    """Purge all collections (except users)"""

    print("\n" + "=" * 60)
    print("🗑️  PURGE ALL COLLECTIONS (EXCEPT USERS)")
    print("=" * 60)

    # Create backup if requested
    if create_backup:
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_dir = ROOT_DIR / "backups" / f"backup_{timestamp}"
        backup_dir.mkdir(parents=True, exist_ok=True)

        print(f"\n📦 Creating backup in: {backup_dir}")
        print("-" * 60)

        total_backed_up = 0
        for collection_name in ALL_COLLECTIONS:
            backed_up = await backup_collection(collection_name, backup_dir)
            total_backed_up += backed_up

        print(f"\n✅ Backup complete: {total_backed_up} total documents")

    # Confirm before purging
    print("\n" + "⚠️  WARNING: THIS WILL DELETE ALL DATA (EXCEPT USERS) ⚠️ ".center(60, "="))
    print("\nCollections that will be cleared:")
    for collection_name in ALL_COLLECTIONS:
        print(f"  - {collection_name}")

    response = input("\n❓ Are you ABSOLUTELY sure you want to purge? Type 'YES' to confirm: ")

    if response != "YES":
        print("\n❌ Purge cancelled. No data was deleted.")
        return

    # Purge all collections
    print("\n🗑️  Purging collections...")
    print("-" * 60)

    total_deleted = 0
    for collection_name in ALL_COLLECTIONS:
        deleted = await purge_collection(collection_name)
        total_deleted += deleted

    print("-" * 60)
    print(f"✅ Purge complete: {total_deleted} total documents deleted")

    # Show final status
    await count_documents()


async def purge_specific_collections(collection_names: list, create_backup=True):
    """Purge specific collections only"""

    print("\n" + "=" * 60)
    print(f"🗑️  PURGE SPECIFIC COLLECTIONS")
    print("=" * 60)

    # Validate collection names
    invalid = [c for c in collection_names if c not in ALL_COLLECTIONS]
    if invalid:
        print(f"\n❌ Error: Invalid collection names: {', '.join(invalid)}")
        print(f"\nValid collections: {', '.join(ALL_COLLECTIONS)}")
        return

    # Create backup if requested
    if create_backup:
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_dir = ROOT_DIR / "backups" / f"backup_{timestamp}"
        backup_dir.mkdir(parents=True, exist_ok=True)

        print(f"\n📦 Creating backup in: {backup_dir}")
        print("-" * 60)

        for collection_name in collection_names:
            await backup_collection(collection_name, backup_dir)

    # Confirm before purging
    print("\n" + "⚠️  WARNING: THIS WILL DELETE DATA ⚠️ ".center(60, "="))
    print("\nCollections that will be cleared:")
    for collection_name in collection_names:
        collection = db[collection_name]
        count = await collection.count_documents({})
        print(f"  - {collection_name} ({count} documents)")

    response = input("\n❓ Are you sure you want to purge these collections? Type 'YES' to confirm: ")

    if response != "YES":
        print("\n❌ Purge cancelled. No data was deleted.")
        return

    # Purge collections
    print("\n🗑️  Purging collections...")
    print("-" * 60)

    total_deleted = 0
    for collection_name in collection_names:
        deleted = await purge_collection(collection_name)
        total_deleted += deleted

    print("-" * 60)
    print(f"✅ Purge complete: {total_deleted} total documents deleted")

    # Show final status
    await count_documents()


async def interactive_menu():
    """Interactive menu for purging database"""

    print("\n" + "=" * 60)
    print("🗄️  NAVRANG JEWELLERS - DATABASE PURGE TOOL".center(60))
    print("=" * 60)

    # Show current status
    await count_documents()

    print("\n📋 OPTIONS:")
    print("  1. Purge ALL collections (except users) - Clear entire database")
    print("  2. Purge specific collections - Choose which to clear")
    print("  3. View collection counts - Check database status")
    print("  4. Exit without changes")

    choice = input("\n❓ Enter your choice (1-4): ").strip()

    if choice == "1":
        await purge_all_collections(create_backup=True)

    elif choice == "2":
        print("\n📋 Available collections:")
        for i, collection_name in enumerate(ALL_COLLECTIONS, 1):
            collection = db[collection_name]
            count = await collection.count_documents({})
            print(f"  {i:2}. {collection_name:<30} ({count} documents)")

        print("\n💡 Enter collection numbers separated by commas (e.g., 1,3,5)")
        print("   Or enter collection names separated by commas (e.g., customers,suppliers)")

        selection = input("\n❓ Your selection: ").strip()

        # Parse selection
        selected_collections = []
        if selection:
            parts = [p.strip() for p in selection.split(',')]
            for part in parts:
                if part.isdigit():
                    idx = int(part) - 1
                    if 0 <= idx < len(ALL_COLLECTIONS):
                        selected_collections.append(ALL_COLLECTIONS[idx])
                elif part in ALL_COLLECTIONS:
                    selected_collections.append(part)

        if selected_collections:
            await purge_specific_collections(selected_collections, create_backup=True)
        else:
            print("\n❌ No valid collections selected.")

    elif choice == "3":
        await count_documents()

    elif choice == "4":
        print("\n👋 Exiting without changes.")

    else:
        print("\n❌ Invalid choice. Exiting without changes.")


async def main():
    """Main entry point"""
    try:
        await interactive_menu()
    except KeyboardInterrupt:
        print("\n\n⚠️  Interrupted by user. Exiting safely...")
    finally:
        client.close()
        print("\n✅ Database connection closed.\n")


if __name__ == "__main__":
    asyncio.run(main())
