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
