"""
🔒 P0 FIX: Initialize Atomic Counters for Existing Data

ONE-TIME MIGRATION SCRIPT

This script initializes the atomic counter collection with the current
highest order/receipt numbers from your existing data.

WHY NEEDED:
- Old system used regex queries to find last order number
- New system uses atomic counters (find_one_and_update)
- Must seed counters with current max values to prevent duplicates

RUN THIS ONCE AFTER DEPLOYING P0 FIXES:
    python -m scripts.init_counters
"""

import asyncio
import sys
import os
from datetime import datetime

# Add parent directory to path
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app import database
from motor.motor_asyncio import AsyncIOMotorClient


async def init_counters():
    """Initialize atomic counters from existing data"""
    
    print("🔧 Initializing Atomic Counters...")
    print("=" * 60)
    
    # Connect to database
    await database.init_db()
    
    # Current year
    current_year = datetime.now().year
    
    # ========== INITIALIZE ORDER NUMBER COUNTER ==========
    print(f"\n📋 Processing Order Numbers for {current_year}...")
    
    # Find highest order number for current year
    prefix = f"NJ-{current_year}-"
    last_order = await database.db.orders.find_one(
        {"order_number": {"$regex": f"^{prefix}"}},
        sort=[("order_number", -1)]
    )
    
    if last_order:
        try:
            order_num_str = last_order["order_number"].split("-")[-1]
            if order_num_str.isdigit():
                last_num = int(order_num_str)
                
                # Create/update counter
                counter_id = f"order_number_{current_year}"
                result = await database.db.counters.update_one(
                    {"_id": counter_id},
                    {"$set": {"sequence": last_num}},
                    upsert=True
                )
                
                print(f"   ✅ Last order: {last_order['order_number']}")
                print(f"   ✅ Counter set to: {last_num}")
                print(f"   ✅ Next order will be: {prefix}{(last_num + 1):04d}")
            else:
                print(f"   ⚠️  Invalid format: {last_order['order_number']}")
                print(f"   ✅ Starting counter at 1")
                await database.db.counters.update_one(
                    {"_id": f"order_number_{current_year}"},
                    {"$set": {"sequence": 0}},
                    upsert=True
                )
        except Exception as e:
            print(f"   ❌ Error parsing order number: {e}")
            print(f"   ✅ Starting counter at 1")
            await database.db.counters.update_one(
                {"_id": f"order_number_{current_year}"},
                {"$set": {"sequence": 0}},
                upsert=True
            )
    else:
        print(f"   ℹ️  No orders found for {current_year}")
        print(f"   ✅ Starting counter at 0")
        await database.db.counters.update_one(
            {"_id": f"order_number_{current_year}"},
            {"$set": {"sequence": 0}},
            upsert=True
        )
    
    # ========== INITIALIZE RECEIPT NUMBER COUNTER ==========
    print(f"\n💰 Processing Receipt Numbers for {current_year}...")
    
    # Find highest receipt number for current year
    receipt_prefix = f"JC-{current_year}-"
    last_receipt = await database.db.order_payments.find_one(
        {"receipt_number": {"$regex": f"^{receipt_prefix}"}},
        sort=[("receipt_number", -1)]
    )
    
    if last_receipt:
        try:
            receipt_num_str = last_receipt["receipt_number"].split("-")[-1]
            if receipt_num_str.isdigit():
                last_num = int(receipt_num_str)
                
                # Create/update counter
                counter_id = f"receipt_number_{current_year}"
                result = await database.db.counters.update_one(
                    {"_id": counter_id},
                    {"$set": {"sequence": last_num}},
                    upsert=True
                )
                
                print(f"   ✅ Last receipt: {last_receipt['receipt_number']}")
                print(f"   ✅ Counter set to: {last_num}")
                print(f"   ✅ Next receipt will be: {receipt_prefix}{(last_num + 1):04d}")
            else:
                print(f"   ⚠️  Invalid format: {last_receipt['receipt_number']}")
                print(f"   ✅ Starting counter at 1")
                await database.db.counters.update_one(
                    {"_id": f"receipt_number_{current_year}"},
                    {"$set": {"sequence": 0}},
                    upsert=True
                )
        except Exception as e:
            print(f"   ❌ Error parsing receipt number: {e}")
            print(f"   ✅ Starting counter at 1")
            await database.db.counters.update_one(
                {"_id": f"receipt_number_{current_year}"},
                {"$set": {"sequence": 0}},
                upsert=True
            )
    else:
        print(f"   ℹ️  No receipts found for {current_year}")
        print(f"   ✅ Starting counter at 0")
        await database.db.counters.update_one(
            {"_id": f"receipt_number_{current_year}"},
            {"$set": {"sequence": 0}},
            upsert=True
        )
    
    # ========== VERIFY COUNTERS ==========
    print(f"\n🔍 Verifying Counters...")
    
    all_counters = await database.db.counters.find({}).to_list(None)
    for counter in all_counters:
        print(f"   ✅ {counter['_id']}: {counter['sequence']}")
    
    print("\n" + "=" * 60)
    print("✅ Counter Initialization Complete!")
    print("\n🚀 Next Steps:")
    print("   1. Deploy updated backend code")
    print("   2. Test order creation")
    print("   3. Verify unique order numbers")
    print("=" * 60)


if __name__ == "__main__":
    print("\n" + "=" * 60)
    print("  🔒 P0 FIX: Atomic Counter Initialization")
    print("=" * 60)
    print("\nThis will initialize atomic counters from your existing data.")
    print("Safe to run multiple times (idempotent).")
    print("\n⚠️  WARNING: Make sure backend server is STOPPED during migration!")
    
    response = input("\nContinue? (yes/no): ")
    
    if response.lower() in ['yes', 'y']:
        asyncio.run(init_counters())
    else:
        print("\n❌ Cancelled by user")
