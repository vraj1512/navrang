"""
Database Connection and Initialization

Manages MongoDB connection and provides database instance.
Also handles database indexing for performance optimization.
"""

import logging
from motor.motor_asyncio import AsyncIOMotorClient
from .config import Config


# MongoDB client and database instances
client: AsyncIOMotorClient = None
db = None


def get_database():
    """Get database instance"""
    return db


async def connect_to_mongodb():
    """
    Connect to MongoDB
    Called during application startup
    """
    global client, db

    logging.info("🔄 Connecting to MongoDB...")

    try:
        client = AsyncIOMotorClient(Config.MONGO_URL)
        db = client[Config.DB_NAME]

        # Test connection
        await client.admin.command('ping')

        logging.info("✅ Connected to MongoDB successfully")

    except Exception as e:
        logging.error(f"❌ Failed to connect to MongoDB: {e}")
        raise


async def close_mongodb_connection():
    """
    Close MongoDB connection
    Called during application shutdown
    """
    global client

    if client:
        logging.info("🔄 Closing MongoDB connection...")
        client.close()
        logging.info("✅ MongoDB connection closed")


async def create_database_indexes():
    """
    Create database indexes for performance optimization
    Indexes speed up queries on frequently searched fields
    Handles existing indexes gracefully (idempotent)
    """

    async def safe_create_index(collection, field_or_list, unique=False, name=None):
        """Safely create index, handling conflicts with existing indexes"""
        try:
            await collection.create_index(
                field_or_list,
                unique=unique,
                name=name,
                background=True
            )
            return True
        except Exception as e:
            error_str = str(e)
            # Index already exists or conflict - this is OK, skip silently
            if "already exists" in error_str.lower() or "IndexOptionsConflict" in error_str or "IndexAlreadyExists" in error_str:
                return True
            else:
                logging.warning(f"  ⚠️  Could not create index {name} on {collection.name}: {error_str[:80]}")
                return False

    logging.info("🔄 Creating database indexes...")

    try:
        # Users collection
        await safe_create_index(db.users, "id", unique=True, name="idx_users_id")
        await safe_create_index(db.users, "username", unique=True, name="idx_users_username")
        await safe_create_index(db.users, "role", name="idx_users_role")

        # Customers collection
        await safe_create_index(db.customers, "id", unique=True, name="idx_customers_id")
        await safe_create_index(db.customers, "name", name="idx_customers_name")
        await safe_create_index(db.customers, "created_at", name="idx_customers_created_at")

        # Suppliers collection
        await safe_create_index(db.suppliers, "id", unique=True, name="idx_suppliers_id")
        await safe_create_index(db.suppliers, "name", name="idx_suppliers_name")
        await safe_create_index(db.suppliers, "created_at", name="idx_suppliers_created_at")

        # Jewellery entries collection
        await safe_create_index(db.jewellery_entries, "id", unique=True, name="idx_jewellery_id")
        await safe_create_index(db.jewellery_entries, "supplier_id", name="idx_jewellery_supplier_id")
        await safe_create_index(db.jewellery_entries, [("supplier_id", 1), ("created_at", -1)], name="idx_jewellery_supplier_date")
        await safe_create_index(db.jewellery_entries, "status", name="idx_jewellery_status")

        # Settlements collection
        await safe_create_index(db.settlements, "id", unique=True, name="idx_settlements_id")
        await safe_create_index(db.settlements, "supplier_id", name="idx_settlements_supplier_id")
        await safe_create_index(db.settlements, [("supplier_id", 1), ("created_at", -1)], name="idx_settlements_supplier_date")
        await safe_create_index(db.settlements, "settlement_type", name="idx_settlements_type")

        # Customer debits collection
        await safe_create_index(db.customer_debits, "id", unique=True, name="idx_customer_debits_id")
        await safe_create_index(db.customer_debits, "customer_id", name="idx_customer_debits_customer_id")
        await safe_create_index(db.customer_debits, "status", name="idx_customer_debits_status")
        await safe_create_index(db.customer_debits, [("status", 1), ("due_date", 1)], name="idx_customer_debits_status_due")

        # Installment plans collection
        await safe_create_index(db.installment_plans, "id", unique=True, name="idx_installment_plans_id")
        await safe_create_index(db.installment_plans, "customer_id", name="idx_installment_plans_customer_id")
        await safe_create_index(db.installment_plans, "status", name="idx_installment_plans_status")

        # Installment schedules collection
        await safe_create_index(db.installment_schedules, "id", unique=True, name="idx_installment_schedules_id")
        await safe_create_index(db.installment_schedules, "plan_id", name="idx_installment_schedules_plan_id")
        await safe_create_index(db.installment_schedules, "customer_id", name="idx_installment_schedules_customer_id")
        await safe_create_index(db.installment_schedules, [("status", 1), ("due_date", 1)], name="idx_installment_schedules_status_due")

        # Installment payments collection
        await safe_create_index(db.installment_payments, "id", unique=True, name="idx_installment_payments_id")
        await safe_create_index(db.installment_payments, "plan_id", name="idx_installment_payments_plan_id")
        await safe_create_index(db.installment_payments, "customer_id", name="idx_installment_payments_customer_id")

        # Payment reminders collection
        await safe_create_index(db.payment_reminders, "id", unique=True, name="idx_payment_reminders_id")
        await safe_create_index(db.payment_reminders, "customer_id", name="idx_payment_reminders_customer_id")
        await safe_create_index(db.payment_reminders, "status", name="idx_payment_reminders_status")
        await safe_create_index(db.payment_reminders, "due_date", name="idx_payment_reminders_due_date")

        # Pending approvals collection
        await safe_create_index(db.pending_approvals, "id", unique=True, name="idx_pending_approvals_id")
        await safe_create_index(db.pending_approvals, "status", name="idx_pending_approvals_status")

        # Sales entries collection
        await safe_create_index(db.sales_entries, "id", unique=True, name="idx_sales_entries_id")
        await safe_create_index(db.sales_entries, "customer_id", name="idx_sales_entries_customer_id")

        # Audit logs collection
        await safe_create_index(db.audit_logs, "id", unique=True, name="idx_audit_logs_id")
        await safe_create_index(db.audit_logs, "user_id", name="idx_audit_logs_user_id")
        await safe_create_index(db.audit_logs, "action", name="idx_audit_logs_action")
        await safe_create_index(db.audit_logs, "timestamp", name="idx_audit_logs_timestamp")

        logging.info("✅ Database indexes created successfully")

    except Exception as e:
        logging.error(f"❌ Failed to create indexes: {e}")
        # Don't raise - indexes are optimization, not critical for startup
