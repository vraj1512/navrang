#!/usr/bin/env python3
"""
Migration Script: Normalize voucher_images for existing entries

This script fixes entries that were created before the voucher_images normalization
was added to the approval workflow. It ensures all entries have the voucher_images
array properly populated.

Usage:
    python3 migrate_voucher_images.py [--dry-run]
"""
import asyncio
import sys
import os
from motor.motor_asyncio import AsyncIOMotorClient

# Add parent directory to path to import models
sys.path.insert(0, os.path.dirname(__file__))

async def migrate_voucher_images(dry_run=True):
    """
    Migrate existing entries to ensure voucher_images normalization

    For entries that have voucher_image but no voucher_images array,
    convert the single image to an array format.
    """
    # Connect to MongoDB
    mongo_uri = os.getenv('MONGO_URI', 'mongodb://localhost:27017')
    client = AsyncIOMotorClient(mongo_uri)
    db = client['navrang']

    print("=" * 80)
    print("VOUCHER IMAGES MIGRATION SCRIPT")
    print("=" * 80)
    print(f"Mode: {'DRY RUN (no changes)' if dry_run else 'LIVE (will modify database)'}")
    print("-" * 80)

    # Find entries that need migration
    # Criteria: Has voucher_image but no voucher_images, OR voucher_images is empty
    entries_cursor = db.jewellery_entries.find({
        "$or": [
            # Has single voucher_image but no voucher_images array
            {
                "voucher_image": {"$exists": True, "$ne": None},
                "voucher_images": {"$exists": False}
            },
            # Has single voucher_image and empty voucher_images array
            {
                "voucher_image": {"$exists": True, "$ne": None},
                "voucher_images": []
            },
            # Has single voucher_image and null voucher_images
            {
                "voucher_image": {"$exists": True, "$ne": None},
                "voucher_images": None
            }
        ]
    })

    entries_to_migrate = await entries_cursor.to_list(length=None)

    print(f"\nFound {len(entries_to_migrate)} entries that need migration\n")

    if len(entries_to_migrate) == 0:
        print("✅ No entries need migration. All entries already have proper voucher_images format.")
        client.close()
        return

    migrated_count = 0
    error_count = 0

    for entry in entries_to_migrate:
        entry_id = entry.get('id', 'UNKNOWN')
        voucher_image = entry.get('voucher_image')

        print(f"Entry {entry_id}:")
        print(f"  Current voucher_image: {voucher_image}")
        print(f"  Current voucher_images: {entry.get('voucher_images')}")

        # Create voucher_images array from single voucher_image
        if voucher_image:
            new_voucher_images = [voucher_image]
            print(f"  → Will set voucher_images: {new_voucher_images}")

            if not dry_run:
                try:
                    result = await db.jewellery_entries.update_one(
                        {"id": entry_id},
                        {"$set": {"voucher_images": new_voucher_images}}
                    )
                    if result.modified_count > 0:
                        print(f"  ✅ Migrated successfully")
                        migrated_count += 1
                    else:
                        print(f"  ⚠️  No changes made (already up to date?)")
                except Exception as e:
                    print(f"  ❌ Error: {e}")
                    error_count += 1
            else:
                print(f"  🔍 DRY RUN - would migrate")
                migrated_count += 1
        else:
            print(f"  ⚠️  Skipping (no voucher_image to convert)")

        print()

    print("=" * 80)
    print("MIGRATION SUMMARY")
    print("=" * 80)
    print(f"Total entries found: {len(entries_to_migrate)}")
    print(f"Successfully migrated: {migrated_count}")
    print(f"Errors: {error_count}")
    print(f"Mode: {'DRY RUN' if dry_run else 'LIVE'}")
    print("=" * 80)

    if dry_run:
        print("\n💡 This was a dry run. To apply changes, run:")
        print("   python3 migrate_voucher_images.py --live")
    else:
        print("\n✅ Migration complete! Entries have been updated.")

    client.close()

if __name__ == "__main__":
    # Check for --live flag
    dry_run = "--live" not in sys.argv

    if not dry_run:
        print("\n⚠️  WARNING: Running in LIVE mode. Database will be modified!")
        response = input("Type 'yes' to continue: ")
        if response.lower() != 'yes':
            print("Migration cancelled.")
            sys.exit(0)

    asyncio.run(migrate_voucher_images(dry_run=dry_run))
