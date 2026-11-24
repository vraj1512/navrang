"""
Database Connection and Initialization

Manages MongoDB connection and provides database instance.
Also handles database indexing for performance optimization.
"""

import logging
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo.errors import OperationFailure
from .config import Config


# MongoDB client and database instances
client: AsyncIOMotorClient = None
db = None


def get_database():
    """Get database instance"""
    return db


def get_mongo_client():
    """
    Get MongoDB client for transaction support.

    Used for multi-document transactions that require atomic operations.
    Transactions require MongoDB replica set (not standalone).

    Returns:
        AsyncIOMotorClient: MongoDB client instance

    Example:
        async with await get_mongo_client().start_session() as session:
            async with session.start_transaction():
                # Atomic operations here
                pass
    """
    return client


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

    critical_index_failures = []

    async def safe_create_index(
        collection,
        field_or_list,
        unique=False,
        name=None,
        sparse=False,
        partialFilterExpression=None,
        expireAfterSeconds=None,
    ):
        """Safely create index, handling conflicts with existing indexes.
        On IndexOptionsConflict (options changed), drops the stale index and recreates it."""
        kwargs = {"unique": unique, "name": name}
        if sparse:
            kwargs["sparse"] = sparse
        if partialFilterExpression is not None:
            kwargs["partialFilterExpression"] = partialFilterExpression
        if expireAfterSeconds is not None:
            kwargs["expireAfterSeconds"] = expireAfterSeconds
        try:
            await collection.create_index(field_or_list, **kwargs)
            return True
        except OperationFailure as e:
            # Codes 85/86 mean the named definition conflicts with what is requested.
            # Drop and recreate so key and option changes actually take effect.
            if e.code in (85, 86) and name:
                try:
                    await collection.drop_index(name)
                    await collection.create_index(field_or_list, **kwargs)
                    logging.info(f"  ♻️  Recreated index {name} on {collection.name} with updated options")
                    return True
                except Exception as e2:
                    logging.warning(f"  ⚠️  Could not recreate index {name} on {collection.name}: {str(e2)[:80]}")
                    return False
            # code 68 = IndexAlreadyExists with an equivalent definition.
            if e.code == 68 or "already exists" in str(e).lower():
                return True
            logging.warning(f"  ⚠️  Could not create index {name} on {collection.name}: {str(e)[:80]}")
            return False
        except Exception as e:
            logging.warning(f"  ⚠️  Could not create index {name} on {collection.name}: {str(e)[:80]}")
            return False

    logging.info("🔄 Creating database indexes...")

    try:
        # Users collection
        await safe_create_index(db.users, "id", unique=True, name="idx_users_id")
        await safe_create_index(db.users, "username", unique=True, name="idx_users_username")
        await safe_create_index(db.users, "role", name="idx_users_role")

        # Notification feed + web-push subscriptions (push feature — additive)
        await safe_create_index(db.notifications, "id", unique=True, name="idx_notifications_id")
        await safe_create_index(db.notifications, [("user_id", 1), ("created_at", -1)], name="idx_notifications_user_created")
        await safe_create_index(db.push_subscriptions, "endpoint", unique=True, name="idx_push_subscriptions_endpoint")
        await safe_create_index(db.push_subscriptions, "user_id", name="idx_push_subscriptions_user_id")

        # Family trade history (angel_trade_history): one point per account
        # per watch cycle, TTL-trimmed to two years. Orders/fills kept forever.
        from app.services.angel_trade_history import HISTORY_TTL_SECONDS
        await safe_create_index(
            db.angel_trade_history,
            [("account_id", 1), ("fetched_at_epoch", 1)],
            unique=True, name="idx_angel_hist_account_time")
        await safe_create_index(
            db.angel_trade_history, "fetched_at_epoch",
            name="idx_angel_hist_ttl", expireAfterSeconds=HISTORY_TTL_SECONDS)
        await safe_create_index(
            db.angel_trade_orders, [("account_id", 1), ("orderid", 1)],
            unique=True, name="idx_angel_orders_account_order")
        await safe_create_index(
            db.angel_trade_orders, "last_seen_epoch", name="idx_angel_orders_seen")
        await safe_create_index(
            db.angel_trade_trades,
            [("account_id", 1), ("orderid", 1), ("filltime", 1),
             ("fillsize", 1), ("fillprice", 1)],
            unique=True, name="idx_angel_trades_fill_identity")
        await safe_create_index(
            db.angel_trade_trades, "last_seen_epoch", name="idx_angel_trades_seen")

        # WhatsApp deals (pipelines kanban): lookups by phone and stage
        await safe_create_index(db.whatsapp_deals, "id", unique=True, name="idx_whatsapp_deals_id")
        await safe_create_index(db.whatsapp_deals, "phone", name="idx_whatsapp_deals_phone")
        await safe_create_index(db.whatsapp_deals, "stage", name="idx_whatsapp_deals_stage")
        # Conversation metadata (assignment, status) and notes
        await safe_create_index(db.whatsapp_conversation_meta, "phone", unique=True, name="idx_wa_conv_meta_phone")
        await safe_create_index(db.whatsapp_notes, [("phone", 1), ("created_at", -1)], name="idx_wa_notes_phone_created")
        await safe_create_index(db.whatsapp_contact_meta, "phone", unique=True, name="idx_wa_contact_meta_phone")
        # Public API keys (hash only, prefix for display)
        await safe_create_index(db.api_keys, "id", unique=True, name="idx_api_keys_id")
        await safe_create_index(db.api_keys, "key_hash", unique=True, name="idx_api_keys_hash")

        # Customers collection
        await safe_create_index(db.customers, "id", unique=True, name="idx_customers_id")
        await safe_create_index(db.customers, "name", name="idx_customers_name")
        await safe_create_index(db.customers, "created_at", name="idx_customers_created_at")
        # CRITICAL FIX: Add phone number index for fast customer lookup by phone
        # This is used on every order creation when searching for existing customers
        await safe_create_index(db.customers, "contact", name="idx_customers_contact")
        # Old-ERP identity. Unique so a re-run of the Munim importer cannot
        # insert the same legacy customer twice.
        #
        # This must be PARTIAL, not sparse. A sparse unique index still indexes
        # a document where the field exists with a null value, so one
        # API-created customer with `munim_user_id: None` made every later
        # customer insert fail with E11000 on `{munim_user_id: null}`. The API
        # reported that as "Customer with phone number <x> already exists",
        # even when no customer had that phone. Only real string ids are
        # indexed now, so any number of new-ERP customers can share the absent
        # value. safe_create_index migrates the old sparse definition in place.
        await safe_create_index(
            db.customers,
            "munim_user_id",
            unique=True,
            name="idx_customers_munim_user_id",
            partialFilterExpression={
                "munim_user_id": {"$type": "string", "$gt": ""},
            },
        )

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
        if not await safe_create_index(
            db.settlements,
            [("created_by", 1), ("idempotency_key", 1)],
            unique=True,
            name="idx_settlements_creator_idempotency",
            partialFilterExpression={"idempotency_key": {"$type": "string", "$gt": ""}},
        ):
            critical_index_failures.append("idx_settlements_creator_idempotency")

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
        # Retry keys must be unique, while legacy/keyless payments remain allowed.
        await safe_create_index(
            db.installment_payments,
            "idempotency_key",
            unique=True,
            name="idx_installment_payments_idempotency",
            partialFilterExpression={"idempotency_key": {"$type": "string"}},
        )

        # Payment reminders collection
        await safe_create_index(db.payment_reminders, "id", unique=True, name="idx_payment_reminders_id")
        await safe_create_index(db.payment_reminders, "customer_id", name="idx_payment_reminders_customer_id")
        await safe_create_index(db.payment_reminders, "status", name="idx_payment_reminders_status")
        await safe_create_index(db.payment_reminders, "due_date", name="idx_payment_reminders_due_date")

        # Pending approvals collection
        await safe_create_index(db.pending_approvals, "id", unique=True, name="idx_pending_approvals_id")
        await safe_create_index(db.pending_approvals, "status", name="idx_pending_approvals_status")
        if not await safe_create_index(
            db.pending_approvals,
            [("type", 1), ("data.entry_id", 1), ("data.item_index", 1), ("status", 1)],
            unique=True,
            name="idx_pending_supplier_return_identity",
            partialFilterExpression={"type": "supplier_return", "status": "pending"},
        ):
            critical_index_failures.append("idx_pending_supplier_return_identity")
        if not await safe_create_index(
            db.pending_approvals,
            [("type", 1), ("submitted_by", 1), ("data.idempotency_key", 1), ("status", 1)],
            unique=True,
            name="idx_pending_approvals_settlement_idempotency",
            partialFilterExpression={
                "type": "settlement",
                "status": "pending",
                "data.idempotency_key": {"$type": "string", "$gt": ""},
            },
        ):
            critical_index_failures.append("idx_pending_approvals_settlement_idempotency")

        # Sales entries collection
        await safe_create_index(db.sales_entries, "id", unique=True, name="idx_sales_entries_id")
        await safe_create_index(db.sales_entries, "customer_id", name="idx_sales_entries_customer_id")

        # Customer CRM: interaction timeline, due follow-ups, and AI proposals.
        # These supplement ERP records and intentionally do not store financial state.
        await safe_create_index(db.customer_interactions, "id", unique=True, name="idx_customer_interactions_id")
        await safe_create_index(
            db.customer_interactions,
            [("customer_id", 1), ("firm_id", 1), ("created_at", -1)],
            name="idx_customer_interactions_timeline",
        )
        await safe_create_index(
            db.customer_interactions,
            [("firm_id", 1), ("status", 1), ("follow_up_at", 1)],
            name="idx_customer_interactions_follow_up",
        )
        await safe_create_index(db.customer_ai_proposals, "id", unique=True, name="idx_customer_ai_proposals_id")
        await safe_create_index(
            db.customer_ai_proposals,
            [("customer_id", 1), ("firm_id", 1), ("created_at", -1)],
            name="idx_customer_ai_proposals_timeline",
        )
        await safe_create_index(
            db.customer_ai_proposals,
            [("firm_id", 1), ("status", 1), ("created_at", -1)],
            name="idx_customer_ai_proposals_review",
        )

        # Assisted-workflow safety ledger. Raw proposal text is intentionally
        # absent; this only tracks deterministic policy decisions and hashes.
        await safe_create_index(db.ai_safety_events, "id", unique=True, name="idx_ai_safety_events_id")
        await safe_create_index(
            db.ai_safety_events,
            [("firm_id", 1), ("timestamp", -1)],
            name="idx_ai_safety_events_firm_timeline",
        )
        await safe_create_index(
            db.ai_safety_events,
            [("firm_id", 1), ("decision", 1), ("timestamp", -1)],
            name="idx_ai_safety_events_decision_timeline",
        )

        # ====================================================================
        # Audit logs collection (append-only — never updated/deleted by app code)
        # ====================================================================
        # Compound indexes here speed up the common audit queries:
        #   - "show me everything that happened to invoice X"  -> resource lookup
        #   - "show me all logins by user Y in last 30 days"  -> user/action timeline
        #   - "show me all 'delete' actions in last 24 hours" -> action audit trail
        # Without these indexes, audit log queries devolve to full collection scans
        # once the table grows past a few hundred thousand rows.
        await safe_create_index(db.audit_logs, "id", unique=True, name="idx_audit_logs_id")
        await safe_create_index(db.audit_logs, "user_id", name="idx_audit_logs_user_id")
        await safe_create_index(db.audit_logs, "action", name="idx_audit_logs_action")
        await safe_create_index(db.audit_logs, "timestamp", name="idx_audit_logs_timestamp")
        await safe_create_index(db.audit_logs, "resource_id", name="idx_audit_logs_resource_id")
        await safe_create_index(db.audit_logs, "resource_type", name="idx_audit_logs_resource_type")
        # Compound: "history of resource X" — resource_type+id+time descending
        await safe_create_index(
            db.audit_logs,
            [("resource_type", 1), ("resource_id", 1), ("timestamp", -1)],
            name="idx_audit_logs_resource_timeline"
        )
        # Compound: "user Y's actions over time"
        await safe_create_index(
            db.audit_logs,
            [("user_id", 1), ("timestamp", -1)],
            name="idx_audit_logs_user_timeline"
        )
        # Compound: "all <action> events over time" (e.g., all deletes today)
        await safe_create_index(
            db.audit_logs,
            [("action", 1), ("timestamp", -1)],
            name="idx_audit_logs_action_timeline"
        )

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
        # Only retry-keyed payments participate. A sparse compound index still
        # indexes documents where order_id exists but idempotency_key is missing.
        await safe_create_index(
            db.order_payments,
            [("order_id", 1), ("idempotency_key", 1)],
            unique=True,
            name="idx_order_payments_idempotency",
            partialFilterExpression={"idempotency_key": {"$type": "string"}},
        )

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

        # Radhika market snapshots collection
        await safe_create_index(db.radhika_snapshots, "date", unique=True, name="idx_radhika_snapshots_date")
        await safe_create_index(db.radhika_snapshots, [("date", -1)], name="idx_radhika_snapshots_date_desc")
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
        # MD5 hash for exact-bytes duplicate detection (iPhone-Photos-style dedup)
        await safe_create_index(db.file_uploads, "md5", name="idx_file_uploads_md5")

        # WebAuthn credentials collection
        await safe_create_index(db.webauthn_credentials, "id", unique=True, name="idx_webauthn_credentials_id")
        await safe_create_index(db.webauthn_credentials, "user_id", name="idx_webauthn_credentials_user_id")
        await safe_create_index(db.webauthn_credentials, "credential_id", unique=True, name="idx_webauthn_credentials_credential_id")

        # WebAuthn challenges collection with TTL (auto-expire after 600 seconds)
        await safe_create_index(db.webauthn_challenges, "challenge", unique=True, name="idx_webauthn_challenges_challenge")
        await safe_create_index(db.webauthn_challenges, "user_id", name="idx_webauthn_challenges_user_id")
        # TTL index - drop-and-recreate to handle expireAfterSeconds changes across deployments
        try:
            await db.webauthn_challenges.create_index(
                "created_at",
                expireAfterSeconds=600,
                name="idx_webauthn_challenges_ttl"
            )
        except Exception as ttl_err:
            ttl_err_str = str(ttl_err)
            if "IndexOptionsConflict" in ttl_err_str or "already exists" in ttl_err_str.lower():
                # Drop the old TTL index and recreate with new expiry
                try:
                    await db.webauthn_challenges.drop_index("idx_webauthn_challenges_ttl")
                    await db.webauthn_challenges.create_index(
                        "created_at",
                        expireAfterSeconds=600,
                        name="idx_webauthn_challenges_ttl"
                    )
                    logging.info("✅ Recreated idx_webauthn_challenges_ttl with expireAfterSeconds=600")
                except Exception as drop_err:
                    logging.warning(f"⚠️  Could not update TTL index: {drop_err}")

        # 📦 Phase 17: Inventory collection indexes
        await safe_create_index(db.inventory_balances, "purity", unique=True, name="idx_inventory_balances_purity")
        await safe_create_index(db.inventory_balances, "last_updated", name="idx_inventory_balances_last_updated")
        await safe_create_index(db.inventory_transactions, "id", unique=True, name="idx_inventory_transactions_id")
        await safe_create_index(db.inventory_transactions, "transaction_type", name="idx_inventory_transactions_type")
        await safe_create_index(db.inventory_transactions, "purity", name="idx_inventory_transactions_purity")
        await safe_create_index(db.inventory_transactions, "order_id", name="idx_inventory_transactions_order_id")
        await safe_create_index(db.inventory_transactions, "created_at", name="idx_inventory_transactions_created_at")
        await safe_create_index(db.inventory_transactions, [("purity", 1), ("created_at", -1)], name="idx_inventory_transactions_purity_date")
        await safe_create_index(db.inventory_transactions, "reversal_of_transaction_id", name="idx_inventory_transactions_reversal", sparse=True)

        # 🚨 CRITICAL: Supplier returns collection indexes (prevents full table scans)
        await safe_create_index(db.supplier_returns, "id", unique=True, name="idx_supplier_returns_id")
        await safe_create_index(db.supplier_returns, "supplier_id", name="idx_supplier_returns_supplier_id")
        await safe_create_index(db.supplier_returns, "return_date", name="idx_supplier_returns_return_date")
        await safe_create_index(db.supplier_returns, "deleted_at", name="idx_supplier_returns_deleted_at")
        await safe_create_index(db.supplier_returns, [("supplier_id", 1), ("deleted_at", 1)], name="idx_supplier_returns_supplier_deleted")
        if not await safe_create_index(
            db.supplier_returns,
            [("entry_id", 1), ("item_index", 1)],
            unique=True,
            name="idx_supplier_returns_live_entry_item",
            partialFilterExpression={
                "deleted_at": None,
                "entry_id": {"$type": "string"},
                "item_index": {"$type": "number"},
            },
        ):
            critical_index_failures.append("idx_supplier_returns_live_entry_item")

        # ====================================================================
        # Invoices collection
        # ====================================================================
        await safe_create_index(db.invoices, "id", unique=True, name="idx_invoices_id")
        await safe_create_index(db.invoices, "customer_id", name="idx_invoices_customer_id")
        await safe_create_index(db.invoices, "status", name="idx_invoices_status")
        await safe_create_index(db.invoices, "created_at", name="idx_invoices_created_at")
        await safe_create_index(db.invoices, "deleted_at", name="idx_invoices_deleted_at")
        await safe_create_index(db.invoices, [("status", 1), ("created_at", -1)], name="idx_invoices_status_date")

        # Production contains historical cancelled/deleted rows whose numbers were
        # later reused by finalized bills. Preserve that audit history, while making
        # every finalized statutory invoice unique from now on.
        finalized_number_index = "idx_invoices_finalized_number_v2"
        if not await safe_create_index(
            db.invoices,
            [("invoice_number", 1), ("status", 1)],
            unique=True,
            name=finalized_number_index,
            partialFilterExpression={
                "invoice_number": {"$type": "string"},
                "status": "Finalized",
            },
        ):
            critical_index_failures.append(finalized_number_index)
        else:
            # Build the replacement first. Only then remove the legacy definition,
            # so a failed build never leaves finalized invoice numbers unprotected.
            try:
                await db.invoices.drop_index("idx_invoices_number")
                logging.info("  ♻️  Removed legacy idx_invoices_number after v2 became active")
            except OperationFailure as drop_error:
                if drop_error.code != 27:  # IndexNotFound is expected after the first startup.
                    logging.warning(f"  ⚠️  Could not remove legacy invoice index: {drop_error}")
            except Exception as drop_error:
                logging.warning(f"  ⚠️  Could not remove legacy invoice index: {drop_error}")
        # Compound: "live invoices for customer X" — Customer 360 + ledger queries
        await safe_create_index(
            db.invoices,
            [("customer_id", 1), ("deleted_at", 1), ("created_at", -1)],
            name="idx_invoices_customer_active_date"
        )

        # ====================================================================
        # Firm-scoped indexes for IE1 multi-firm support
        # Records without firm_id are treated as "NJ" (backward-compat rule)
        # ====================================================================
        await safe_create_index(db.invoices, [("firm_id", 1), ("created_at", -1)], name="idx_invoices_firm_created")
        # HUID search — allows regex on items[].huid without full collection scan
        await safe_create_index(db.invoices, "items.huid", name="idx_invoices_items_huid", sparse=True)
        await safe_create_index(
            db.invoices,
            "items.gross_weight",
            name="idx_invoices_items_gross_weight",
            sparse=True,
        )
        await safe_create_index(
            db.invoices,
            "items.net_weight",
            name="idx_invoices_items_net_weight",
            sparse=True,
        )
        # Immutable before/after snapshots for finalized invoice corrections and splits.
        await safe_create_index(db.invoice_revisions, "id", unique=True, name="idx_invoice_revisions_id")
        await safe_create_index(
            db.invoice_revisions,
            [("invoice_id", 1), ("created_at", -1)],
            name="idx_invoice_revisions_invoice_date",
        )
        if not await safe_create_index(
            db.invoice_revisions,
            "idempotency_key",
            unique=True,
            name="idx_invoice_revisions_idempotency",
            partialFilterExpression={"idempotency_key": {"$type": "string"}},
        ):
            critical_index_failures.append("idx_invoice_revisions_idempotency")
        await safe_create_index(db.orders, [("firm_id", 1), ("created_at", -1)], name="idx_orders_firm_created")
        await safe_create_index(db.advances, [("firm_id", 1), ("customer_id", 1)], name="idx_advances_firm_customer")
        await safe_create_index(db.customer_debits, [("firm_id", 1), ("customer_id", 1)], name="idx_debits_firm_customer")
        await safe_create_index(db.installment_plans, [("firm_id", 1), ("customer_id", 1)], name="idx_installments_firm_customer")
        await safe_create_index(db.cash_flow_entries, [("firm_id", 1), ("created_at", -1)], name="idx_cashflow_firm_created")
        if not await safe_create_index(
            db.cash_flow_entries,
            [("firm_id", 1), ("created_by", 1), ("idempotency_key", 1)],
            unique=True,
            name="idx_cashflow_firm_creator_idempotency",
            partialFilterExpression={"idempotency_key": {"$type": "string", "$gt": ""}, "deleted_at": None},
        ):
            critical_index_failures.append("idx_cashflow_firm_creator_idempotency")

        # Cashfree Payments — all records are NJ-only, but firm_id remains indexed
        # so every operational query makes that boundary explicit.
        async def create_cashfree_index(collection, fields, *, name, unique=False, **kwargs):
            created = await safe_create_index(
                collection,
                fields,
                unique=unique,
                name=name,
                **kwargs,
            )
            if Config.CASHFREE_ENABLED and unique and not created:
                critical_index_failures.append(name)
            return created

        await create_cashfree_index(db.cashfree_payment_requests, "id", unique=True, name="idx_cashfree_requests_id")
        await create_cashfree_index(db.cashfree_payment_requests, "token_hash", unique=True, name="idx_cashfree_requests_token")
        await safe_create_index(
            db.cashfree_payment_requests,
            [("invoice_id", 1), ("created_at", -1)],
            name="idx_cashfree_requests_invoice_date",
        )
        await safe_create_index(
            db.cashfree_payment_requests,
            [("firm_id", 1), ("status", 1), ("expires_at", 1)],
            name="idx_cashfree_requests_firm_status_expiry",
        )
        await safe_create_index(
            db.cashfree_payment_requests,
            [("firm_id", 1), ("gateway_verified_at", -1)],
            name="idx_cashfree_requests_campaign_month",
        )
        await create_cashfree_index(
            db.cashfree_payment_requests,
            "active_invoice_slot",
            unique=True,
            name="idx_cashfree_requests_active_invoice",
            partialFilterExpression={"active_invoice_slot": {"$type": "string"}},
        )
        await create_cashfree_index(db.cashfree_payment_attempts, "id", unique=True, name="idx_cashfree_attempts_id")
        await create_cashfree_index(db.cashfree_payment_attempts, "order_id", unique=True, name="idx_cashfree_attempts_order")
        await create_cashfree_index(
            db.cashfree_payment_attempts,
            "active_slot",
            unique=True,
            name="idx_cashfree_attempts_active_slot",
            partialFilterExpression={"active_slot": {"$type": "string"}},
        )
        await create_cashfree_index(
            db.cashfree_payment_attempts,
            "cf_payment_id",
            unique=True,
            name="idx_cashfree_attempts_cf_payment",
            partialFilterExpression={"cf_payment_id": {"$type": "string", "$gt": ""}},
        )
        await safe_create_index(
            db.cashfree_payment_attempts,
            [("request_id", 1), ("created_at", -1)],
            name="idx_cashfree_attempts_request_date",
        )
        await create_cashfree_index(db.cashfree_webhook_events, "id", unique=True, name="idx_cashfree_webhooks_id")
        await safe_create_index(db.cashfree_webhook_events, "received_at", name="idx_cashfree_webhooks_received")
        await create_cashfree_index(db.cashfree_refunds, "id", unique=True, name="idx_cashfree_refunds_id")
        await create_cashfree_index(db.cashfree_refunds, "refund_id", unique=True, name="idx_cashfree_refunds_refund")
        await create_cashfree_index(
            db.cashfree_refunds,
            "cf_refund_id",
            unique=True,
            name="idx_cashfree_refunds_cf_refund",
            partialFilterExpression={"cf_refund_id": {"$type": "string", "$gt": ""}},
        )
        await safe_create_index(
            db.cashfree_refunds,
            [("invoice_id", 1), ("created_at", -1)],
            name="idx_cashfree_refunds_invoice_date",
        )
        # Advances collection
        await safe_create_index(db.advances, "id", unique=True, name="idx_advances_id")
        await safe_create_index(db.advances, "customer_id", name="idx_advances_customer_id")
        await safe_create_index(db.advances, "status", name="idx_advances_status")
        await safe_create_index(db.advances, "created_at", name="idx_advances_created_at")
        await safe_create_index(db.advances, [("customer_id", 1), ("status", 1)], name="advances_customer_status_idx")
        await safe_create_index(db.advances, [("created_at", -1)], name="advances_created_at_idx")
        # Idempotency uniqueness — partialFilterExpression on string type so the many
        # advances with idempotency_key absent/null don't collide (MongoDB sparse alone
        # still indexes nulls). Dupe-scan on prod confirmed 0 existing string keys, so
        # this builds safely. Stops a double-tap from creating two advances.
        await safe_create_index(db.advances, "idempotency_key", unique=True, name="idx_advances_idempotency", partialFilterExpression={"idempotency_key": {"$type": "string"}})

        # Cash flow users collection
        await safe_create_index(db.cash_flow_users, "id", unique=True, name="idx_cash_flow_users_id")
        await safe_create_index(db.cash_flow_users, "created_at", name="idx_cash_flow_users_created_at")

        # Cash flow entries collection
        await safe_create_index(db.cash_flow_entries, "id", unique=True, name="idx_cash_flow_entries_id")
        await safe_create_index(db.cash_flow_entries, "user_id", name="idx_cash_flow_entries_user_id")
        await safe_create_index(db.cash_flow_entries, "status", name="idx_cash_flow_entries_status")
        await safe_create_index(db.cash_flow_entries, "deleted_at", name="idx_cash_flow_entries_deleted_at")
        await safe_create_index(db.cash_flow_entries, [("user_id", 1), ("status", 1), ("deleted_at", 1)], name="idx_cash_flow_entries_user_status_deleted")

        # ====================================================================
        # Stock items collection
        # ====================================================================
        # `barcode` MUST be unique (sparse handles legacy rows without barcodes)
        # — duplicates here cause double-sell bugs in POS scan-to-bill.
        await safe_create_index(db.stock_items, "id", unique=True, name="idx_stock_items_id")
        if not await safe_create_index(
            db.stock_items,
            "tag_number",
            unique=True,
            name="idx_stock_items_tag_number",
        ):
            critical_index_failures.append("idx_stock_items_tag_number")
        await safe_create_index(db.stock_items, "barcode", unique=True, sparse=True, name="idx_stock_items_barcode")
        await safe_create_index(db.stock_items, "status", name="idx_stock_items_status")
        await safe_create_index(db.stock_items, "supplier_id", name="idx_stock_items_supplier_id")
        await safe_create_index(db.stock_items, "supplier_name", name="idx_stock_items_supplier_name")
        await safe_create_index(db.stock_items, "batch_id", name="idx_stock_items_batch_id")
        await safe_create_index(
            db.stock_items,
            "set_group_id",
            name="idx_stock_items_set_group_id",
        )
        await safe_create_index(
            db.stock_items,
            [("batch_id", 1), ("tag_number", 1)],
            name="idx_stock_items_batch_tag_number",
        )
        if not await safe_create_index(
            db.stock_batches,
            "batch_id",
            unique=True,
            name="idx_stock_batches_batch_id",
        ):
            critical_index_failures.append("idx_stock_batches_batch_id")
        await safe_create_index(
            db.stock_batches,
            [("updated_at", -1)],
            name="idx_stock_batches_updated_at",
        )
        await safe_create_index(
            db.stock_items,
            [("storage_location_name", 1), ("status", 1), ("deleted_at", 1)],
            name="idx_stock_items_storage_status",
        )
        await safe_create_index(db.stock_items, "deleted_at", name="idx_stock_items_deleted_at")
        await safe_create_index(db.stock_items, "created_at", name="idx_stock_items_created_at")
        await safe_create_index(
            db.stock_items,
            [("tag_workflow_required", 1), ("tag_workflow_state", 1), ("status", 1)],
            name="idx_stock_items_tag_workflow_status",
        )
        if not await safe_create_index(
            db.stock_items,
            [("entered_by_id", 1), ("creation_idempotency_key", 1)],
            unique=True,
            name="idx_stock_items_creator_idempotency",
            partialFilterExpression={
                "creation_idempotency_key": {"$type": "string", "$gt": ""}
            },
        ):
            critical_index_failures.append("idx_stock_items_creator_idempotency")
        if not await safe_create_index(
            db.stock_items,
            "migration_source.munim_ref",
            unique=True,
            name="idx_stock_items_munim_import_ref",
            partialFilterExpression={
                "migration_source.type": "munim_import",
                "migration_source.munim_ref": {"$type": "string", "$gt": ""},
            },
        ):
            critical_index_failures.append("idx_stock_items_munim_import_ref")
        if not await safe_create_index(
            db.stock_items,
            "rfid_epc",
            unique=True,
            name="idx_stock_items_rfid_epc",
            partialFilterExpression={"rfid_epc": {"$type": "string", "$gt": ""}},
        ):
            critical_index_failures.append("idx_stock_items_rfid_epc")
        if not await safe_create_index(
            db.stock_items,
            "rfid_tid",
            unique=True,
            name="idx_stock_items_rfid_tid",
            partialFilterExpression={"rfid_tid": {"$type": "string", "$gt": ""}},
        ):
            critical_index_failures.append("idx_stock_items_rfid_tid")
        # Compound: "available stock for purity X" — common POS scan-list query
        await safe_create_index(
            db.stock_items,
            [("status", 1), ("purity", 1)],
            name="idx_stock_items_status_purity"
        )
        if not await safe_create_index(
            db.stock_items,
            [
                ("location", 1),
                ("status", 1),
                ("deleted_at", 1),
                ("invoice_id", 1),
                ("rfid_epc", 1),
                ("rfid_tid", 1),
            ],
            name="idx_stock_items_tally_eligibility",
        ):
            critical_index_failures.append("idx_stock_items_tally_eligibility")

        # Hallmark-centre dispatch records and HUID claims. Dispatch id/number
        # uniqueness protects retries; the claim registry prevents two return
        # transactions from assigning the same newly issued HUID.
        await safe_create_index(
            db.hallmark_dispatches,
            "id",
            unique=True,
            name="idx_hallmark_dispatches_id",
        )
        await safe_create_index(
            db.hallmark_dispatches,
            "dispatch_number",
            unique=True,
            name="idx_hallmark_dispatches_number",
        )
        await safe_create_index(
            db.hallmark_dispatches,
            [("status", 1), ("created_at", -1)],
            name="idx_hallmark_dispatches_status_created",
        )
        await safe_create_index(
            db.hallmark_dispatches,
            [("batch_ids", 1), ("created_at", -1)],
            name="idx_hallmark_dispatches_batch_created",
        )
        await safe_create_index(
            db.hallmark_huid_claims,
            "huid",
            unique=True,
            name="idx_hallmark_huid_claims_huid",
        )
        await safe_create_index(
            db.hallmark_huid_claims,
            [("dispatch_id", 1), ("tag_number", 1)],
            name="idx_hallmark_huid_claims_dispatch_tag",
        )

        # Expiring customer-facing stock galleries. Only the SHA-256 token hash
        # is stored; MongoDB automatically removes expired share documents.
        await safe_create_index(
            db.stock_gallery_shares,
            "token_hash",
            unique=True,
            name="idx_stock_gallery_shares_token_hash",
        )
        # Expired links remain manageable for 90 days; only purge_at is TTL.
        try:
            await db.stock_gallery_shares.drop_index("idx_stock_gallery_shares_expires_ttl")
        except Exception:
            pass
        try:
            await db.stock_gallery_shares.update_many(
                {"purge_at": {"$exists": False}, "expires_at": {"$type": "date"}},
                [{"$set": {"purge_at": {"$dateAdd": {"startDate": "$expires_at", "unit": "day", "amount": 90}}}}],
            )
        except Exception as exc:
            logging.warning("  ⚠️  Could not backfill gallery share purge dates: %s", str(exc)[:100])
        await safe_create_index(
            db.stock_gallery_shares,
            "purge_at",
            expireAfterSeconds=0,
            name="idx_stock_gallery_shares_purge_ttl",
        )
        await safe_create_index(
            db.stock_gallery_shares,
            [("created_by_id", 1), ("created_at", -1)],
            name="idx_stock_gallery_shares_creator_date",
        )
        await safe_create_index(db.stock_gallery_shares, "expires_at", name="idx_stock_gallery_shares_expires")
        await safe_create_index(db.stock_gallery_shares, "revoked_at", name="idx_stock_gallery_shares_revoked")

        # Gallery-only sales making rate cards. These never mutate stock pricing.
        await safe_create_index(db.gallery_pricing_profiles, "id", unique=True, name="idx_gallery_pricing_profiles_id")
        await safe_create_index(
            db.gallery_pricing_profiles,
            [("is_default", -1), ("effective_date", -1), ("deleted_at", 1)],
            name="idx_gallery_pricing_profiles_default_date",
        )

        # Online Munim stock import staging (additive; never financial).
        await safe_create_index(db.munim_import_staging, "munim_ref", unique=True, name="idx_munim_import_ref")
        await safe_create_index(db.munim_import_staging, [("import_status", 1), ("munim_ref", 1)], name="idx_munim_import_status")
        await safe_create_index(db.munim_import_staging, "huid", sparse=True, name="idx_munim_import_huid")
        await safe_create_index(db.munim_import_staging, "huids.huid", sparse=True, name="idx_munim_import_huids_huid")

        # RFID label print queue. The compound index supports atomic oldest-job claims.
        await safe_create_index(db.print_jobs, "id", unique=True, name="idx_print_jobs_id")
        await safe_create_index(db.print_jobs, "tag_number", name="idx_print_jobs_tag_number")
        await safe_create_index(db.print_jobs, "created_at", name="idx_print_jobs_created_at")
        await safe_create_index(
            db.print_jobs,
            [
                ("status", 1),
                ("printer", 1),
                ("created_at", 1),
                ("queue_group_id", 1),
                ("queue_sequence", 1),
            ],
            name="idx_print_jobs_status_printer_queue_order",
        )
        if not await safe_create_index(
            db.print_jobs,
            [("type", 1), ("tag_number", 1)],
            unique=True,
            name="idx_print_jobs_one_active_tag",
            partialFilterExpression={"active": True},
        ):
            critical_index_failures.append("idx_print_jobs_one_active_tag")

        # One-use server proofs enforce scan -> verify ordering. TTL is a cleanup backstop.
        if not await safe_create_index(
            db.rfid_scan_proofs,
            "id",
            unique=True,
            name="idx_rfid_scan_proofs_id",
        ):
            critical_index_failures.append("idx_rfid_scan_proofs_id")
        await safe_create_index(
            db.rfid_scan_proofs,
            "expires_at",
            name="idx_rfid_scan_proofs_ttl",
            expireAfterSeconds=0,
        )

        # Persistent stock tallies are additive snapshots; no legacy collection exists.
        if not await safe_create_index(
            db.stock_tallies,
            "id",
            unique=True,
            name="idx_stock_tallies_id",
        ):
            critical_index_failures.append("idx_stock_tallies_id")
        if not await safe_create_index(
            db.stock_tallies,
            [("created_by_id", 1), ("idempotency_key", 1)],
            unique=True,
            name="idx_stock_tallies_creator_idempotency",
            partialFilterExpression={"idempotency_key": {"$type": "string", "$gt": ""}},
        ):
            critical_index_failures.append("idx_stock_tallies_creator_idempotency")
        await safe_create_index(
            db.stock_tallies,
            [("status", 1), ("location_scope", 1), ("created_at", -1)],
            name="idx_stock_tallies_status_location_created",
        )
        await safe_create_index(
            db.stock_tallies,
            [("location_scope", 1), ("created_at", -1)],
            name="idx_stock_tallies_location_created",
        )

        # Sessions collection
        await safe_create_index(db.sessions, "user_id", name="idx_sessions_user_id")
        await safe_create_index(
            db.sessions,
            [("user_id", 1), ("session_token", 1)],
            name="idx_sessions_user_token",
        )
        await safe_create_index(
            db.sessions,
            [("is_active", 1), ("expires_at", 1)],
            name="idx_sessions_active_expiry",
        )
        await safe_create_index(db.sessions, "created_at", name="idx_sessions_created_at")
        await safe_create_index(db.sessions, "status", name="idx_sessions_status")

        # Locations collection
        await safe_create_index(db.locations, [("city", 1), ("pincode", 1)], name="idx_locations_city_pincode")

        # Module settings collection
        await safe_create_index(db.module_settings, "user_id", name="idx_module_settings_user_id")

        # 🚨 CRITICAL: Orders customer_id index (for "My Orders" queries)
        await safe_create_index(db.orders, "customer_id", name="idx_orders_customer_id")

        # 🚨 CRITICAL: Customer phone uniqueness (prevents duplicate identity)
        # partialFilterExpression: only enforce uniqueness when contact is a NON-EMPTY
        # string AND the record is not soft-deleted.  Customers created without a
        # WhatsApp number get contact=None (null) and are excluded, allowing many
        # "no-phone" customers to coexist without a DuplicateKeyError on insert.
        await safe_create_index(
            db.customers,
            [("contact", 1), ("deleted_at", 1)],
            unique=True,
            name="idx_customers_contact_unique",
            partialFilterExpression={
                "deleted_at": None,
                "contact": {"$type": "string", "$gt": ""},
            }
        )

        # Counters use MongoDB's built-in unique _id index for atomic sequence keys.

        # Customer debit payments collection
        await safe_create_index(db.customer_debit_payments, "id", unique=True, name="idx_debit_payments_id")
        await safe_create_index(db.customer_debit_payments, "debit_id", name="idx_debit_payments_debit_id")
        await safe_create_index(db.customer_debit_payments, "created_at", name="idx_debit_payments_created_at")
        # Retry keys must be unique, while historic/keyless payments remain allowed.
        await safe_create_index(
            db.customer_debit_payments,
            "idempotency_key",
            unique=True,
            name="idx_debit_payments_idempotency",
            partialFilterExpression={"idempotency_key": {"$type": "string"}},
        )

        # ====================================================================
        # Digital Delivery Challans (CGST Rule 55)
        # ====================================================================
        await safe_create_index(db.challans, "id", unique=True, name="idx_challans_id")
        await safe_create_index(db.challans, "challan_number", unique=True, sparse=True, name="idx_challans_number")
        await safe_create_index(db.challans, [("firm_id", 1), ("created_at", -1)], name="idx_challans_firm_date")
        await safe_create_index(db.challans, "supplier_id", sparse=True, name="idx_challans_supplier")
        await safe_create_index(db.challans, "status", name="idx_challans_status")
        await safe_create_index(db.challans, "delivery_token", sparse=True, name="idx_challans_token")

        # HUID entries collection
        await safe_create_index(db.huid_entries, "id", unique=True, name="idx_huid_entries_id")
        await safe_create_index(
            db.huid_entries, "huid", unique=True, name="idx_huid_entries_huid",
            partialFilterExpression={"deleted_at": None}
        )
        await safe_create_index(db.huid_entries, "purity", name="idx_huid_entries_purity")
        await safe_create_index(db.huid_entries, "category", name="idx_huid_entries_category")
        await safe_create_index(db.huid_entries, "centre", name="idx_huid_entries_centre")
        await safe_create_index(db.huid_entries, "weight_grams", name="idx_huid_entries_weight")
        await safe_create_index(db.huid_entries, "issue_date", name="idx_huid_entries_issue_date")
        await safe_create_index(db.huid_entries, "created_at", name="idx_huid_entries_created_at")
        await safe_create_index(db.huid_entries, "deleted_at", name="idx_huid_entries_deleted_at")

        # Permanent BIS delivery voucher archive (immutable history, keyed by
        # job|request|material as _id). One lookup index for sweeps by job.
        await safe_create_index(db.bis_vouchers, "job_no", name="idx_bis_vouchers_job")

        # Shared HUID category catalog. It is intentionally separate from HUID
        # entries because stock may save a category before its HUID moves here.
        await safe_create_index(db.huid_categories, "id", unique=True, name="idx_huid_categories_id")
        await safe_create_index(
            db.huid_categories,
            "category_key",
            unique=True,
            name="idx_huid_categories_key",
        )

        # ====================================================================
        # RAG embeddings collection (AI natural-language search)
        # ====================================================================
        await safe_create_index(
            db.rag_embeddings,
            [("source_collection", 1), ("source_id", 1)],
            unique=True,
            name="idx_rag_embeddings_source",
        )
        await safe_create_index(db.rag_embeddings, "firm_id", name="idx_rag_embeddings_firm")
        await safe_create_index(db.rag_embeddings, "indexed_at", name="idx_rag_embeddings_indexed_at")

        logging.info("Database indexes created successfully")

    except Exception as e:
        logging.error(f"❌ Failed to create indexes: {e}")
        # Don't raise - indexes are optimization, not critical for startup

    if critical_index_failures:
        raise RuntimeError(
            "Critical indexes failed: " + ", ".join(critical_index_failures)
        )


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

        # SECURITY: Write temporary password to a restricted file instead of stdout/logs
        try:
            setup_file = "/tmp/navrang_setup.txt"
            with open(setup_file, "w") as f:
                f.write(f"Navrang ERP — Initial Admin Setup\n")
                f.write(f"Username: admin\n")
                f.write(f"Temporary Password: {temp_password}\n")
                f.write(f"ACTION REQUIRED: Change this password immediately via /api/auth/change-password\n")
            import os as _os
            _os.chmod(setup_file, 0o600)
        except Exception as _e:
            logging.error(f"Could not write setup file: {_e}")

        logging.warning(
            "⚠️ First-run admin account created. "
            "Temporary password written to /tmp/navrang_setup.txt (chmod 600). "
            "Please change it immediately via /api/auth/change-password"
        )


async def save_challenge(challenge: str, user_id: str, challenge_type: str = "authentication") -> bool:
    """
    Save a WebAuthn challenge to the database with TTL

    Args:
        challenge: Base64-encoded challenge string
        user_id: User ID this challenge is for
        challenge_type: Type of challenge ('registration' or 'authentication')

    Returns:
        bool: True if saved successfully, False otherwise

    Note:
        Challenges automatically expire after 120 seconds due to TTL index
    """
    global db

    try:
        from datetime import datetime

        challenge_doc = {
            "challenge": challenge,
            "user_id": user_id,
            "challenge_type": challenge_type,
            "created_at": datetime.utcnow()  # UTC for TTL index
        }

        await db.webauthn_challenges.insert_one(challenge_doc)
        logging.debug(f"WebAuthn challenge saved for user {user_id}")
        return True

    except Exception as e:
        logging.error(f"Failed to save WebAuthn challenge: {e}")
        return False


async def get_challenge(challenge: str) -> dict:
    """
    Retrieve and delete a WebAuthn challenge (consume-once pattern)

    Args:
        challenge: Base64-encoded challenge string to retrieve

    Returns:
        dict: Challenge document if found, None otherwise

    Note:
        This function implements consume-once semantics - the challenge
        is deleted from the database after retrieval to prevent replay attacks
    """
    global db

    try:
        # Find and delete the challenge in one atomic operation
        challenge_doc = await db.webauthn_challenges.find_one_and_delete(
            {"challenge": challenge}
        )

        if challenge_doc:
            logging.debug(f"WebAuthn challenge retrieved and consumed for user {challenge_doc.get('user_id')}")
            return challenge_doc
        else:
            logging.warning(f"WebAuthn challenge not found or already consumed")
            return None

    except Exception as e:
        logging.error(f"Failed to retrieve WebAuthn challenge: {e}")
        return None
