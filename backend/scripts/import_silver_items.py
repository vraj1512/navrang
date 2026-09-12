#!/usr/bin/env python3
"""Import silver item master data (name, melting, touch) from CSV - Standalone version."""

import asyncio
import csv
import os
import sys
from datetime import datetime
from motor.motor_asyncio import AsyncIOMotorClient

# Encoding mapping
SILVER_MELTING_TO_LETTER = {
    60: 'A', 65: 'B', 70: 'C', 75: 'D', 80: 'E',
    85: 'F', 90: 'G', 95: 'H', 100: 'I',
}

def encode_silver_code(melting: float, touch: float) -> str:
    """Encode melting and touch into alpha-numeric code for silver tags."""
    melting_int = int(melting)
    touch_int = int(touch)
    letter = SILVER_MELTING_TO_LETTER.get(melting_int)
    if letter is None:
        letter = f"X{melting_int}"
    return f"{letter}{touch_int}"


async def import_silver_items(csv_path: str, dry_run: bool = False):
    # Connect to MongoDB using the same env vars as the backend app
    mongo_uri = os.environ.get('MONGO_URL', 'mongodb://nj-mongodb:27017')
    db_name = os.environ.get('DB_NAME', 'navrang_db')
    client = AsyncIOMotorClient(mongo_uri)
    db = client[db_name]
    
    items_to_import = []
    errors = []
    
    with open(csv_path, 'r', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        
        for row_num, row in enumerate(reader, start=2):
            try:
                item_name = row['item_name'].strip()
                category = row['category'].strip()
                touch = float(row['touch'])
                melting = float(row['melting'])
                labour_per_kg = float(row.get('labour_per_kg', 0))
                
                encoded_code = encode_silver_code(melting, touch)
                
                items_to_import.append({
                    'item_name': item_name,
                    'category': category,
                    'touch': str(int(touch)),
                    'melting': melting,
                    'labour_per_kg': labour_per_kg,
                    'encoded_code': encoded_code,
                    'row_num': row_num,
                })
                
            except Exception as e:
                errors.append(f"Row {row_num}: {e}")
    
    print(f"\n{'='*80}")
    print(f"Parsed {len(items_to_import)} items | Errors: {len(errors)}")
    print(f"{'='*80}")
    
    if errors:
        print("\n❌ Errors:")
        for error in errors:
            print(f"  {error}")
    
    if items_to_import:
        print(f"\n📋 Preview (first 10 items):")
        for i, item in enumerate(items_to_import[:10], 1):
            print(f"  {i}. {item['item_name']} ({item['category']}) - "
                  f"Touch: {item['touch']}%, Melting: {item['melting']}%, "
                  f"Code: {item['encoded_code']}")
        if len(items_to_import) > 10:
            print(f"  ... and {len(items_to_import) - 10} more")
    
    if not items_to_import or dry_run:
        print(f"\n✅ DRY RUN COMPLETE - No changes made")
        client.close()
        return
    
    print(f"\n{'='*80}")
    response = input(f"Import {len(items_to_import)} items? (yes/no): ")
    if response.lower() != 'yes':
        print("❌ Import cancelled")
        client.close()
        return
    
    print(f"\n{'='*80}")
    print("IMPORTING...")
    print(f"{'='*80}\n")
    
    success_count = 0
    for item in items_to_import:
        try:
            # Check if item already exists
            existing = await db.silver_item_master.find_one({
                'item_name': item['item_name'],
                'category': item['category']
            })
            
            if existing:
                # Update existing
                await db.silver_item_master.update_one(
                    {'_id': existing['_id']},
                    {'$set': {
                        'touch': item['touch'],
                        'melting': item['melting'],
                        'labour_per_kg': item['labour_per_kg'],
                        'encoded_code': item['encoded_code'],
                    }}
                )
                print(f"✓ Updated: {item['item_name']} (Code: {item['encoded_code']})")
            else:
                # Insert new
                await db.silver_item_master.insert_one({
                    'item_name': item['item_name'],
                    'category': item['category'],
                    'touch': item['touch'],
                    'melting': item['melting'],
                    'labour_per_kg': item['labour_per_kg'],
                    'encoded_code': item['encoded_code'],
                    'created_at': datetime.utcnow().isoformat(),
                })
                print(f"✓ Added: {item['item_name']} (Code: {item['encoded_code']})")
            
            success_count += 1
                
        except Exception as e:
            print(f"✗ Error: {item['item_name']} - {e}")
    
    print(f"\n{'='*80}")
    print(f"✅ IMPORT COMPLETE - {success_count} items imported")
    print(f"{'='*80}")
    client.close()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python import_silver_items.py <csv_file> [--dry-run]")
        sys.exit(1)
    
    asyncio.run(import_silver_items(sys.argv[1], '--dry-run' in sys.argv))
