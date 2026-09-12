#!/usr/bin/env python3
"""Import silver item master data (name, melting, touch) from CSV."""

import asyncio
import csv
import sys
from datetime import datetime
from pathlib import Path

# Add backend directory to path (works from anywhere)
backend_dir = Path(__file__).parent.parent
sys.path.insert(0, str(backend_dir))

from app.database import connect_to_mongo, close_mongo_connection, db
from app.routers.stock import encode_silver_code


async def import_silver_items(csv_path: str, dry_run: bool = False):
    await connect_to_mongo()
    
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
    
    print(f"\nValid: {len(items_to_import)} | Errors: {len(errors)}")
    
    if errors:
        for error in errors:
            print(f"  ❌ {error}")
    
    if not items_to_import or dry_run:
        await close_mongo_connection()
        return
    
    response = input(f"\nImport {len(items_to_import)} items? (yes/no): ")
    if response.lower() != 'yes':
        await close_mongo_connection()
        return
    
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
    
    print(f"\n✓ Imported: {success_count}")
    await close_mongo_connection()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python import_silver_items.py <csv_file> [--dry-run]")
        sys.exit(1)
    
    asyncio.run(import_silver_items(sys.argv[1], '--dry-run' in sys.argv))
