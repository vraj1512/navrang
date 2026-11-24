"""
API Routers - Phase 2 Complete + NEW PHASES
All endpoints extracted into modular routers
"""
from .core import router as core_router
from .auth import router as auth_router
from .users import router as users_router
from .approvals import router as approvals_router
from .modules import router as modules_router
from .customers import router as customers_router
from .customer_crm import router as customer_crm_router
from .ai_safety import router as ai_safety_router
from .installments import router as installments_router
from .debits import router as debits_router
from .reminders import router as reminders_router
from .notifications import router as notifications_router
from .push import router as push_router
from .suppliers import router as suppliers_router
from .files import router as files_router
from .jewellery import router as jewellery_router
from .settlements import router as settlements_router
from .supplier_returns import router as supplier_returns_router  # Supplier returns
from .ledger import router as ledger_router
from .analytics import router as analytics_router
# 🎯 NEW PHASE IMPLEMENTATIONS
from .health import router as health_router
from .exports import router as exports_router
from .reports import router as reports_router
from .purge import router as purge_router
from .supplier_purge import router as supplier_purge_router

# 📦 ORDER MANAGEMENT SYSTEM
from .gold_rates import router as gold_rates_router
from .radhika_market import router as radhika_market_router
from .orders import router as orders_router
from .order_templates import router as order_templates_router  # Phase 16
from .inventory import router as inventory_router  # Phase 17
from .customer_portal import router as customer_portal_router  # Phase 18

# 🤖 AI SERVICES (Phase 13 & 14)
from .ai import router as ai_router

# 🔐 WEBAUTHN (Biometric Login)
from .webauthn import router as webauthn_router

# 📦 DELIVERY TRACKING (QR Code)
from .delivery import router as delivery_router

# 🔒 SESSION MANAGEMENT (Security)
from .sessions import router as sessions_router

# 📦 KARAT ERP - STOCK MODULE
from .stock import router as stock_router
from .stock_report import router as stock_report_router
from .stock_gallery import router as stock_gallery_router
from .hallmark_dispatch import router as hallmark_dispatch_router

# 💰 CASH FLOW MODULE
from .cash_flow import router as cash_flow_router

# 🛒 BILLING & POS
from .billing import router as billing_router
from .cashfree_payments import router as cashfree_payments_router

# 🤖 AI AGENT (OpenClaw)
from .ai_agent import router as ai_agent_router

# 💵 ADVANCE PAYMENTS
from .advance import router as advance_router

# 🟡 GOLD PURCHASE / PERIOD RECONCILIATION
from .gold_purchase import router as gold_purchase_router

# 📦 DIGITAL DELIVERY CHALLAN (CGST Rule 55)
from .challan import router as challan_router
from .bring_back_challan import router as bring_back_challan_router

# 🧾 E-INVOICE (NIC GST IRP)
from .einvoice import router as einvoice_router

# ⚙️ APP SETTINGS
from .settings import router as settings_router
from .insights import router as insights_router

# 🤖 WACRM MEDIA (vision + voice for the WhatsApp bot, shared-secret auth)
from .wacrm_media import router as wacrm_media_router

# 🖼️ R2 IMAGE GALLERY
from .r2_images import router as r2_images_router

# 🏅 HUID MANAGER
from .huid import router as huid_router

# 🔍 RAG — AI natural-language search (read-only, admin-only)
from .rag import router as rag_router

# 💳 API credits — read-only provider balance/usage viewer
from .api_credits import router as api_credits_router

# 📈 Angel One — multi-account SmartAPI monitor (admin-only, read-only)
from .angel_one import router as angel_one_router

# 👨‍👩‍👧 Family trade portal — alerts + AI manager over the Angel One accounts
from .angel_trade import router as angel_trade_router

# 🖥️ System Ops — real server/backup telemetry (admin portal)
from .system_ops import router as system_ops_router

__all__ = [
    "system_ops_router",
    "core_router",
    "auth_router",
    "users_router",
    "approvals_router",
    "modules_router",
    "customers_router",
    "customer_crm_router",
    "ai_safety_router",
    "installments_router",
    "debits_router",
    "reminders_router",
    "notifications_router",
    "suppliers_router",
    "files_router",
    "jewellery_router",
    "settlements_router",
    "supplier_returns_router",  # Supplier returns
    "ledger_router",
    "analytics_router",
    # NEW
    "health_router",
    "exports_router",
    "reports_router",
    "purge_router",
    "supplier_purge_router",
    # ORDER MANAGEMENT
    "gold_rates_router",
    "radhika_market_router",
    "orders_router",
    "order_templates_router",  # Phase 16
    "inventory_router",  # Phase 17
    "customer_portal_router",  # Phase 18
    # AI SERVICES
    "ai_router",
    # WEBAUTHN
    "webauthn_router",
    # DELIVERY TRACKING
    "delivery_router",
    # SESSION MANAGEMENT
    "sessions_router",
    # KARAT ERP - STOCK
    "stock_router",
    "stock_report_router",
    "stock_gallery_router",
    "hallmark_dispatch_router",
    # CASH FLOW
    "cash_flow_router",
    # BILLING
    "billing_router",
    "cashfree_payments_router",
    # AI AGENT
    "ai_agent_router",
    # ADVANCE PAYMENTS
    "advance_router",
    "gold_purchase_router",
    "einvoice_router",
    # DIGITAL DELIVERY CHALLAN
    "challan_router",
    "bring_back_challan_router",
    # APP SETTINGS
    "settings_router",
    "wacrm_media_router",
    "insights_router",
    # R2 IMAGE GALLERY
    "r2_images_router",
    # HUID MANAGER
    "huid_router",
    # RAG AI SEARCH
    "rag_router",
    "api_credits_router",
    "angel_one_router",
    "angel_trade_router",
]
