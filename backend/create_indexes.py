#!/usr/bin/env python3
"""
Database Index Creation Script for Navrang Jewellers
Creates indexes for optimal query performance on MongoDB collections

Run this script after deploying to create all necessary database indexes.
"""

import os
import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo.errors import OperationFailure
from dotenv import load_dotenv
from pathlib import Path

# Load environment variables
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
db_name = os.environ['DB_NAME']

async def create_indexes():
    """Create all database indexes for optimal query performance"""

    print("=" * 80)
    print("CREATING DATABASE INDEXES FOR NAVRANG JEWELLERS")
    print("=" * 80)
    print()

    # Connect to MongoDB
    client = AsyncIOMotorClient(mongo_url)
    db = client[db_name]

    indexes_created = 0
    indexes_skipped = 0

    # Users Collection
    print("📋 Creating indexes for 'users' collection...")
    try:
        await db.users.create_index("username", unique=True, name="idx_users_username")
        await db.users.create_index("created_at", name="idx_users_created_at")
        await db.users.create_index("role", name="idx_users_role")
        indexes_created += 3
        print("  ✅ Created 3 indexes")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 3

    # Customers Collection
    print("\n📋 Creating indexes for 'customers' collection...")
    try:
        await db.customers.create_index("id", unique=True, name="idx_customers_id")
        await db.customers.create_index("name", name="idx_customers_name")
        await db.customers.create_index("contact", name="idx_customers_contact")
        await db.customers.create_index("created_at", name="idx_customers_created_at")
        # Only imported rows carry a real id. The unique munim_user_id is what
        # makes re-running the old-ERP import safe. Partial (not sparse): a
        # sparse unique index would also index the explicit null that every
        # API-created customer used to carry, blocking all later inserts.
        try:
            await db.customers.drop_index("idx_customers_munim_user_id")
        except OperationFailure:
            pass
        await db.customers.create_index(
            "munim_user_id",
            unique=True,
            name="idx_customers_munim_user_id",
            partialFilterExpression={"munim_user_id": {"$type": "string", "$gt": ""}},
        )
        await db.customers.create_index("family_id", name="idx_customers_family_id")
        await db.customers.create_index("tags", name="idx_customers_tags")
        await db.customers.create_index("merged_into", name="idx_customers_merged_into")
        indexes_created += 8
        print("  ✅ Created 8 indexes")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 8

    # Suppliers Collection
    print("\n📋 Creating indexes for 'suppliers' collection...")
    try:
        await db.suppliers.create_index("id", unique=True, name="idx_suppliers_id")
        await db.suppliers.create_index("name", name="idx_suppliers_name")
        await db.suppliers.create_index("created_at", name="idx_suppliers_created_at")
        indexes_created += 3
        print("  ✅ Created 3 indexes")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 3

    # Jewellery Entries Collection
    print("\n📋 Creating indexes for 'jewellery_entries' collection...")
    try:
        await db.jewellery_entries.create_index("id", unique=True, name="idx_jewellery_id")
        await db.jewellery_entries.create_index("supplier_id", name="idx_jewellery_supplier")
        await db.jewellery_entries.create_index("created_at", name="idx_jewellery_created_at")
        await db.jewellery_entries.create_index(
            [("supplier_id", 1), ("created_at", -1)],
            name="idx_jewellery_supplier_date"
        )
        indexes_created += 4
        print("  ✅ Created 4 indexes (including compound index)")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 4

    # Settlements Collection
    print("\n📋 Creating indexes for 'settlements' collection...")
    try:
        await db.settlements.create_index("id", unique=True, name="idx_settlements_id")
        await db.settlements.create_index("supplier_id", name="idx_settlements_supplier")
        await db.settlements.create_index("created_at", name="idx_settlements_created_at")
        await db.settlements.create_index(
            [("supplier_id", 1), ("created_at", -1)],
            name="idx_settlements_supplier_date"
        )
        indexes_created += 4
        print("  ✅ Created 4 indexes (including compound index)")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 4

    # Customer Debits Collection
    print("\n📋 Creating indexes for 'customer_debits' collection...")
    try:
        await db.customer_debits.create_index("id", unique=True, name="idx_debits_id")
        await db.customer_debits.create_index("customer_id", name="idx_debits_customer")
        await db.customer_debits.create_index("status", name="idx_debits_status")
        await db.customer_debits.create_index("due_date", name="idx_debits_due_date")
        await db.customer_debits.create_index("created_at", name="idx_debits_created_at")
        await db.customer_debits.create_index(
            [("customer_id", 1), ("status", 1)],
            name="idx_debits_customer_status"
        )
        indexes_created += 6
        print("  ✅ Created 6 indexes (including compound index)")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 6

    # Installment Plans Collection
    print("\n📋 Creating indexes for 'installment_plans' collection...")
    try:
        await db.installment_plans.create_index("id", unique=True, name="idx_plans_id")
        await db.installment_plans.create_index("customer_id", name="idx_plans_customer")
        await db.installment_plans.create_index("status", name="idx_plans_status")
        await db.installment_plans.create_index("created_at", name="idx_plans_created_at")
        indexes_created += 4
        print("  ✅ Created 4 indexes")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 4

    # Installment Schedules Collection
    print("\n📋 Creating indexes for 'installment_schedules' collection...")
    try:
        await db.installment_schedules.create_index("id", unique=True, name="idx_schedules_id")
        await db.installment_schedules.create_index("plan_id", name="idx_schedules_plan")
        await db.installment_schedules.create_index("due_date", name="idx_schedules_due_date")
        await db.installment_schedules.create_index("status", name="idx_schedules_status")
        await db.installment_schedules.create_index(
            [("plan_id", 1), ("due_date", 1)],
            name="idx_schedules_plan_date"
        )
        await db.installment_schedules.create_index(
            [("status", 1), ("due_date", 1)],
            name="idx_schedules_status_date"
        )
        indexes_created += 6
        print("  ✅ Created 6 indexes (including 2 compound indexes)")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 6

    # Installment Payments Collection
    print("\n📋 Creating indexes for 'installment_payments' collection...")
    try:
        await db.installment_payments.create_index("id", unique=True, name="idx_payments_id")
        await db.installment_payments.create_index("plan_id", name="idx_payments_plan")
        await db.installment_payments.create_index("schedule_id", name="idx_payments_schedule")
        await db.installment_payments.create_index("payment_date", name="idx_payments_date")
        indexes_created += 4
        print("  ✅ Created 4 indexes")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 4

    # Payment Reminders Collection
    print("\n📋 Creating indexes for 'payment_reminders' collection...")
    try:
        await db.payment_reminders.create_index("id", unique=True, name="idx_reminders_id")
        await db.payment_reminders.create_index("customer_id", name="idx_reminders_customer")
        await db.payment_reminders.create_index("reminder_date", name="idx_reminders_date")
        await db.payment_reminders.create_index("status", name="idx_reminders_status")
        await db.payment_reminders.create_index(
            [("status", 1), ("reminder_date", 1)],
            name="idx_reminders_status_date"
        )
        indexes_created += 5
        print("  ✅ Created 5 indexes (including compound index)")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 5

    # Pending Approvals Collection
    print("\n📋 Creating indexes for 'pending_approvals' collection...")
    try:
        await db.pending_approvals.create_index("id", unique=True, name="idx_approvals_id")
        await db.pending_approvals.create_index("status", name="idx_approvals_status")
        await db.pending_approvals.create_index("submitted_at", name="idx_approvals_submitted")
        await db.pending_approvals.create_index("submitted_by", name="idx_approvals_submitter")
        indexes_created += 4
        print("  ✅ Created 4 indexes")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 4

    # Sales Entries Collection
    print("\n📋 Creating indexes for 'sales_entries' collection...")
    try:
        await db.sales_entries.create_index("id", unique=True, name="idx_sales_id")
        await db.sales_entries.create_index("customer_id", name="idx_sales_customer")
        await db.sales_entries.create_index("created_at", name="idx_sales_created_at")
        indexes_created += 3
        print("  ✅ Created 3 indexes")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 3

    # Module Settings Collection
    print("\n📋 Creating indexes for 'module_settings' collection...")
    try:
        await db.module_settings.create_index("module_id", unique=True, name="idx_module_id")
        indexes_created += 1
        print("  ✅ Created 1 index")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 1

    # ============== ORDER MANAGEMENT SYSTEM ==============

    # Gold Rates Collection
    print("\n📋 Creating indexes for 'gold_rates' collection...")
    try:
        await db.gold_rates.create_index("id", unique=True, name="idx_gold_rates_id")
        await db.gold_rates.create_index("rate_date", unique=True, name="idx_gold_rates_date")
        await db.gold_rates.create_index("created_at", name="idx_gold_rates_created")
        indexes_created += 3
        print("  ✅ Created 3 indexes")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 3

    # Orders Collection
    print("\n📋 Creating indexes for 'orders' collection...")
    try:
        await db.orders.create_index("id", unique=True, name="idx_orders_id")
        await db.orders.create_index("order_number", unique=True, name="idx_orders_number")
        await db.orders.create_index("customer_id", name="idx_orders_customer")
        await db.orders.create_index("customer_phone", name="idx_orders_phone")
        await db.orders.create_index("status", name="idx_orders_status")
        await db.orders.create_index("expected_delivery_date", name="idx_orders_delivery")
        await db.orders.create_index("created_at", name="idx_orders_created")
        await db.orders.create_index("deleted_at", name="idx_orders_deleted")
        await db.orders.create_index(
            [("status", 1), ("expected_delivery_date", 1)],
            name="idx_orders_status_delivery"
        )
        await db.orders.create_index(
            [("customer_phone", 1), ("status", 1)],
            name="idx_orders_phone_status"
        )
        await db.orders.create_index(
            [("items.assigned_karigar_id", 1), ("status", 1)],
            name="idx_orders_karigar_status"
        )
        indexes_created += 11
        print("  ✅ Created 11 indexes (including 3 compound indexes)")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 11

    # Order Payments Collection
    print("\n📋 Creating indexes for 'order_payments' collection...")
    try:
        await db.order_payments.create_index("id", unique=True, name="idx_order_payments_id")
        await db.order_payments.create_index("receipt_number", unique=True, name="idx_order_payments_receipt")
        await db.order_payments.create_index("order_id", name="idx_order_payments_order")
        await db.order_payments.create_index("customer_phone", name="idx_order_payments_phone")
        await db.order_payments.create_index("payment_date", name="idx_order_payments_date")
        await db.order_payments.create_index("created_at", name="idx_order_payments_created")
        indexes_created += 6
        print("  ✅ Created 6 indexes")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 6

    # Order Changes Collection
    print("\n📋 Creating indexes for 'order_changes' collection...")
    try:
        await db.order_changes.create_index("id", unique=True, name="idx_order_changes_id")
        await db.order_changes.create_index("order_id", name="idx_order_changes_order")
        await db.order_changes.create_index("change_date", name="idx_order_changes_date")
        await db.order_changes.create_index("change_type", name="idx_order_changes_type")
        indexes_created += 4
        print("  ✅ Created 4 indexes")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 4

    # Order Reminders Collection
    print("\n📋 Creating indexes for 'order_reminders' collection...")
    try:
        await db.order_reminders.create_index("id", unique=True, name="idx_order_reminders_id")
        await db.order_reminders.create_index("order_id", name="idx_order_reminders_order")
        await db.order_reminders.create_index("reminder_date", name="idx_order_reminders_date")
        await db.order_reminders.create_index("status", name="idx_order_reminders_status")
        await db.order_reminders.create_index(
            [("status", 1), ("reminder_date", 1)],
            name="idx_order_reminders_status_date"
        )
        indexes_created += 5
        print("  ✅ Created 5 indexes (including compound index)")
    except Exception as e:
        print(f"  ⚠️  Some indexes may already exist: {str(e)}")
        indexes_skipped += 5

    # Close connection
    client.close()

    print()
    print("=" * 80)
    print("INDEX CREATION SUMMARY")
    print("=" * 80)
    print(f"✅ Indexes created successfully: {indexes_created}")
    if indexes_skipped > 0:
        print(f"⚠️  Indexes skipped (may already exist): {indexes_skipped}")
    print(f"📊 Total indexes: {indexes_created + indexes_skipped}")
    print()
    print("🚀 Database is now optimized for queries!")
    print("=" * 80)

if __name__ == "__main__":
    asyncio.run(create_indexes())
