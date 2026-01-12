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
        # 🚨 P0 FIX: Add connection timeouts to prevent indefinite hangs
        # 🚨 P2 FIX: Add connection pool limits to prevent resource exhaustion
        client = AsyncIOMotorClient(
            Config.MONGO_URL,
            serverSelectionTimeoutMS=5000,  # 5 second timeout for server selection
            connectTimeoutMS=5000,          # 5 second timeout for initial connection
            socketTimeoutMS=30000,          # 30 second timeout for socket operations
            maxPoolSize=50,                 # Max 50 connections in pool
            minPoolSize=10,                 # Keep 10 connections warm
            maxIdleTimeMS=45000             # Close idle connections after 45s
        )
        db = client[Config.DB_NAME]

        # Test connection with timeout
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
            # 🚨 P0 FIX: Remove deprecated 'background=True' parameter (deprecated in MongoDB 4.2+)
            await collection.create_index(
                field_or_list,
                unique=unique,
                name=name
                # background=True  # REMOVED: Deprecated - all index builds are background by default now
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
        # 🚨 P1 FIX: Make supplier name unique to prevent race condition duplicates
        await safe_create_index(db.suppliers, "name", unique=True, name="idx_suppliers_name")
        await safe_create_index(db.suppliers, "created_at", name="idx_suppliers_created_at")

        # Jewellery entries collection
        await safe_create_index(db.jewellery_entries, "id", unique=True, name="idx_jewellery_id")
        await safe_create_index(db.jewellery_entries, "supplier_id", name="idx_jewellery_supplier_id")
        await safe_create_index(db.jewellery_entries, [("supplier_id", 1), ("created_at", -1)], name="idx_jewellery_supplier_date")
        await safe_create_index(db.jewellery_entries, "status", name="idx_jewellery_status")
        # 🚨 P2 FIX: Add index on entry_date for date-range queries
        await safe_create_index(db.jewellery_entries, "entry_date", name="idx_jewellery_entry_date")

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

        # 🚨 P0 FIX: Orders collection indexes
        await safe_create_index(db.orders, "id", unique=True, name="idx_orders_id")
        await safe_create_index(db.orders, "order_number", unique=True, name="idx_orders_order_number")
        await safe_create_index(db.orders, "status", name="idx_orders_status")
        await safe_create_index(db.orders, "customer_phone", name="idx_orders_customer_phone")
        await safe_create_index(db.orders, "expected_delivery_date", name="idx_orders_delivery_date")
        await safe_create_index(db.orders, [("status", 1), ("expected_delivery_date", 1)], name="idx_orders_status_delivery")
        await safe_create_index(db.orders, "created_at", name="idx_orders_created_at")

        # 🚨 P0 FIX: Order payments collection indexes
        await safe_create_index(db.order_payments, "id", unique=True, name="idx_order_payments_id")
        await safe_create_index(db.order_payments, "order_id", name="idx_order_payments_order_id")
        await safe_create_index(db.order_payments, "receipt_number", unique=True, name="idx_order_payments_receipt_number")
        await safe_create_index(db.order_payments, "payment_date", name="idx_order_payments_payment_date")

        # 🚨 P0 FIX: Order changes collection indexes
        await safe_create_index(db.order_changes, "id", unique=True, name="idx_order_changes_id")
        await safe_create_index(db.order_changes, "order_id", name="idx_order_changes_order_id")
        await safe_create_index(db.order_changes, "change_date", name="idx_order_changes_change_date")

        # 🚨 P0 FIX: Order reminders collection indexes
        await safe_create_index(db.order_reminders, "id", unique=True, name="idx_order_reminders_id")
        await safe_create_index(db.order_reminders, "order_id", name="idx_order_reminders_order_id")
        await safe_create_index(db.order_reminders, "reminder_date", name="idx_order_reminders_reminder_date")
        await safe_create_index(db.order_reminders, "status", name="idx_order_reminders_status")
        await safe_create_index(db.order_reminders, [("status", 1), ("reminder_date", 1)], name="idx_order_reminders_status_date")

        # 🚨 P0 FIX: Gold rates collection indexes
        await safe_create_index(db.gold_rates, "id", unique=True, name="idx_gold_rates_id")
        await safe_create_index(db.gold_rates, "rate_date", unique=True, name="idx_gold_rates_rate_date")
        await safe_create_index(db.gold_rates, [("rate_date", -1)], name="idx_gold_rates_rate_date_desc")

        # 🚨 P0 FIX: Bulk WhatsApp campaigns collection indexes
        await safe_create_index(db.bulk_whatsapp_campaigns, "id", unique=True, name="idx_bulk_campaigns_id")
        await safe_create_index(db.bulk_whatsapp_campaigns, "status", name="idx_bulk_campaigns_status")
        await safe_create_index(db.bulk_whatsapp_campaigns, "created_at", name="idx_bulk_campaigns_created_at")
        await safe_create_index(db.bulk_whatsapp_campaigns, [("status", 1), ("created_at", -1)], name="idx_bulk_campaigns_status_date")

        # 🚨 P0 FIX: Bulk WhatsApp recipients collection indexes
        await safe_create_index(db.bulk_whatsapp_recipients, "id", unique=True, name="idx_bulk_recipients_id")
        await safe_create_index(db.bulk_whatsapp_recipients, "campaign_id", name="idx_bulk_recipients_campaign_id")
        await safe_create_index(db.bulk_whatsapp_recipients, "phone", name="idx_bulk_recipients_phone")
        await safe_create_index(db.bulk_whatsapp_recipients, "message_status", name="idx_bulk_recipients_message_status")
        await safe_create_index(db.bulk_whatsapp_recipients, [("campaign_id", 1), ("message_status", 1)], name="idx_bulk_recipients_campaign_status")

        # 🚨 P0 FIX: Bulk WhatsApp logs collection indexes
        await safe_create_index(db.bulk_whatsapp_logs, "id", unique=True, name="idx_bulk_logs_id")
        await safe_create_index(db.bulk_whatsapp_logs, "campaign_id", name="idx_bulk_logs_campaign_id")
        await safe_create_index(db.bulk_whatsapp_logs, "created_at", name="idx_bulk_logs_created_at")
        await safe_create_index(db.bulk_whatsapp_logs, [("campaign_id", 1), ("created_at", -1)], name="idx_bulk_logs_campaign_date")

        # 📦 Phase 16: Order Templates collection indexes
        await safe_create_index(db.order_templates, "id", unique=True, name="idx_order_templates_id")
        await safe_create_index(db.order_templates, "category", name="idx_order_templates_category")
        await safe_create_index(db.order_templates, "is_active", name="idx_order_templates_is_active")
        await safe_create_index(db.order_templates, "is_public", name="idx_order_templates_is_public")
        await safe_create_index(db.order_templates, "created_by_id", name="idx_order_templates_created_by_id")
        await safe_create_index(db.order_templates, "deleted_at", name="idx_order_templates_deleted_at")
        await safe_create_index(db.order_templates, [("category", 1), ("is_active", 1)], name="idx_order_templates_category_active")

        # File uploads collection (for ownership tracking)
        await safe_create_index(db.file_uploads, "key", unique=True, name="idx_file_uploads_key")
        await safe_create_index(db.file_uploads, "owner_id", name="idx_file_uploads_owner_id")

        # 📦 Phase 17: Inventory collection indexes
        await safe_create_index(db.inventory_balances, "purity", unique=True, name="idx_inventory_balances_purity")
        await safe_create_index(db.inventory_balances, "last_updated", name="idx_inventory_balances_last_updated")
        await safe_create_index(db.inventory_transactions, "id", unique=True, name="idx_inventory_transactions_id")
        await safe_create_index(db.inventory_transactions, "transaction_type", name="idx_inventory_transactions_type")
        await safe_create_index(db.inventory_transactions, "purity", name="idx_inventory_transactions_purity")
        await safe_create_index(db.inventory_transactions, "order_id", name="idx_inventory_transactions_order_id")
        await safe_create_index(db.inventory_transactions, "created_at", name="idx_inventory_transactions_created_at")
        await safe_create_index(db.inventory_transactions, [("purity", 1), ("created_at", -1)], name="idx_inventory_transactions_purity_date")

        logging.info("✅ Database indexes created successfully")

    except Exception as e:
        logging.error(f"❌ Failed to create indexes: {e}")
        # Don't raise - indexes are optimization, not critical for startup


async def init_default_users():
    """
    Initialize default admin user if no users exist
    Creates a temporary admin account with random password on first deployment
    """
    global db

    # Check if any admin user exists
    admin_user = await db.users.find_one({"role": "admin"})

    if not admin_user:
        # Import dependencies
        from .models.user import User
        from .utils.security import get_password_hash
        import secrets

        # Create initial admin user with TEMPORARY password
        # IMPORTANT: User MUST change this password on first login
        temp_password = secrets.token_urlsafe(16)  # Generate random temporary password

        user_obj = User(
            username="admin",
            full_name="System Administrator",
            role="admin",
            allowed_modules=[],
            requires_approval=False
        )

        # 🚨 P0 FIX: Use model_dump() for Pydantic v2 (dict() is deprecated)
        user_dict = user_obj.model_dump() if hasattr(user_obj, 'model_dump') else user_obj.dict()
        user_dict["password_hash"] = get_password_hash(temp_password)
        user_dict["must_change_password"] = True  # Force password change
        # 🚨 P0 SECURITY FIX: NEVER store plaintext password in database, even temporarily!
        # temp_password is only shown in console output, never stored in DB
        # user_dict["temp_password"] = temp_password  # REMOVED - SECURITY VIOLATION

        await db.users.insert_one(user_dict)

        # SECURITY: Print to stdout ONLY (not to log files) to avoid password exposure in logs
        # This will only be visible in the deployment console during initial startup
        print("\n" + "=" * 80)
        print("🔐 INITIAL ADMIN ACCOUNT CREATED")
        print(f"📧 Username: admin")
        print(f"🔑 Temporary Password: {temp_password}")
        print("⚠️  SAVE THIS PASSWORD IMMEDIATELY - IT WILL NOT BE SHOWN AGAIN!")
        print("⚠️  You MUST change this password on first login!")
        print("⚠️  This password is NOT stored in logs for security reasons.")
        print("=" * 80 + "\n")

        # Log that admin was created without exposing password
        logging.warning("Initial admin account created. Temporary password displayed on console (not logged).")
