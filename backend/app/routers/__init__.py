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
from .installments import router as installments_router
from .debits import router as debits_router
from .reminders import router as reminders_router
from .notifications import router as notifications_router
from .suppliers import router as suppliers_router
from .files import router as files_router
from .jewellery import router as jewellery_router
from .settlements import router as settlements_router
from .ledger import router as ledger_router
from .analytics import router as analytics_router
# 🎯 NEW PHASE IMPLEMENTATIONS
from .health import router as health_router
from .exports import router as exports_router
from .reports import router as reports_router
from .purge import router as purge_router

# 📦 ORDER MANAGEMENT SYSTEM
from .gold_rates import router as gold_rates_router
from .orders import router as orders_router
from .order_templates import router as order_templates_router  # Phase 16
from .inventory import router as inventory_router  # Phase 17
from .customer_portal import router as customer_portal_router  # Phase 18

# 🤖 AI SERVICES (Phase 13 & 14)
from .ai import router as ai_router

# 📱 WHATSAPP WEB (Phase 15)
from .whatsapp_web import router as whatsapp_web_router

# 📨 BULK WHATSAPP MARKETING
from .bulk_whatsapp import router as bulk_whatsapp_router

__all__ = [
    "core_router",
    "auth_router",
    "users_router",
    "approvals_router",
    "modules_router",
    "customers_router",
    "installments_router",
    "debits_router",
    "reminders_router",
    "notifications_router",
    "suppliers_router",
    "files_router",
    "jewellery_router",
    "settlements_router",
    "ledger_router",
    "analytics_router",
    # NEW
    "health_router",
    "exports_router",
    "reports_router",
    "purge_router",
    # ORDER MANAGEMENT
    "gold_rates_router",
    "orders_router",
    "order_templates_router",  # Phase 16
    "inventory_router",  # Phase 17
    "customer_portal_router",  # Phase 18
    # AI SERVICES
    "ai_router",
    # WHATSAPP WEB
    "whatsapp_web_router",
    # BULK WHATSAPP
    "bulk_whatsapp_router",
]
