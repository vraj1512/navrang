"""Central permission catalog and backwards-compatible access resolution.

The ERP historically stored both opaque IDs (``module2``) and readable module
IDs (``jewellery``) in ``users.allowed_modules``.  Access System v2 keeps that
field for compatibility, but treats its entries as permission IDs: modules
grant safe baseline capabilities while sensitive actions remain explicit.
"""

from __future__ import annotations

from typing import Iterable


LEGACY_PERMISSION_ALIASES = {
    "module1": "suppliers",
    "module2": "jewellery",
    "module3": "settlements",
    "module4": "ledger",
    "module5": "purge",
    "module6": "customers",
    "module7": "installments",
}


# Before Access System v2, these workspaces were reachable through a mixture of
# open React routes and broad staff API roles even when no readable module ID was
# stored. Preserve that behavior until an admin explicitly saves the user in v2.
LEGACY_ROLE_BASELINES = {
    "staff": {"pos", "billing", "customers", "customer_finance", "suppliers"},
    "manager": {"pos", "billing", "customers", "customer_finance", "suppliers"},
}


PERMISSION_GROUPS = [
    {
        "group": "Billing & POS",
        "description": "Create bills, manage estimates, and control high-risk invoice corrections.",
        "modules": [
            {"id": "pos", "name": "POS workspace", "description": "Open POS and prepare customer bills.", "type": "module"},
            {"id": "billing", "name": "Invoice workspace", "description": "Browse invoices and the estimate queue.", "type": "module"},
            {"id": "billing.view", "name": "View invoices", "description": "Search, open, print, and share invoices.", "type": "action"},
            {"id": "billing.create", "name": "Create draft invoices", "description": "Create and save new POS drafts.", "type": "action"},
            {"id": "billing.finalize", "name": "Finalize invoices", "description": "Assign invoice numbers, sell stock, and post payments.", "type": "action", "risk": "high"},
            {"id": "billing.manage_estimates", "name": "Manage drafts & estimates", "description": "Edit, queue, reorder, and remove non-finalized bills.", "type": "action"},
            {"id": "billing.edit_finalized", "name": "Correct finalized invoices", "description": "Edit legally and financially sensitive finalized bills.", "type": "action", "risk": "critical"},
            {"id": "billing.delete_finalized", "name": "Cancel finalized invoices", "description": "Soft-delete finalized bills and restore stock/advance balances.", "type": "action", "risk": "critical"},
        ],
    },
    {
        "group": "Customers & Collections",
        "description": "Customer records, advances, debits, installments, and reminders.",
        "modules": [
            {"id": "customers", "name": "Customer management", "description": "Add, edit, and view customer records.", "type": "module"},
            {"id": "customer_finance", "name": "Customer finance", "description": "View customer debits and installment activity.", "type": "module"},
            {"id": "installments", "name": "Installment plans", "description": "Create and maintain installment schedules.", "type": "module"},
            {"id": "payment_reminders", "name": "Payment reminders", "description": "View and send collection reminders.", "type": "module"},
        ],
    },
    {
        "group": "Suppliers & Jewellery",
        "description": "Supplier master, incoming jewellery, settlements, returns, and ledger.",
        "modules": [
            {"id": "suppliers", "name": "Supplier management", "description": "Add, edit, and view suppliers and karigars.", "type": "module"},
            {"id": "jewellery", "name": "Jewellery entries", "description": "Create incoming jewellery accounting entries.", "type": "module"},
            {"id": "settlements", "name": "Settlements & returns", "description": "Create supplier settlements and returns.", "type": "module"},
            {"id": "ledger", "name": "Supplier ledger", "description": "View supplier balances and statements.", "type": "module"},
            {"id": "approvals_manage", "name": "Review approvals", "description": "Approve or reject another user's submitted entries.", "type": "action", "risk": "high"},
        ],
    },
    {
        "group": "Inventory & Physical Stock",
        "description": "Gold balances, tagged pieces, RFID, labels, imports, and stock audits.",
        "modules": [
            {"id": "inventory", "name": "Gold inventory (full)", "description": "Legacy full gold inventory access.", "type": "module"},
            {"id": "inventory_read", "name": "Inventory view", "description": "View gold inventory and physical stock.", "type": "module"},
            {"id": "inventory_write", "name": "Inventory entry", "description": "Add and update physical stock records.", "type": "module"},
            {"id": "stock_read", "name": "Stock view", "description": "Browse tagged stock pieces.", "type": "module"},
            {"id": "stock_write", "name": "Stock add & edit", "description": "Create and update tagged pieces.", "type": "module"},
            {"id": "stock_audit", "name": "Stock audit", "description": "Run RFID tallies and reconciliation.", "type": "module", "risk": "high"},
            {"id": "stock_import", "name": "Bulk stock import", "description": "Import legacy stock data.", "type": "module", "risk": "high"},
            {"id": "stock_print", "name": "Print labels", "description": "Generate and queue stock labels.", "type": "module"},
            {"id": "stock_delete", "name": "Delete stock", "description": "Soft-delete eligible unsold stock pieces.", "type": "action", "risk": "critical"},
            {"id": "stock.view", "name": "View stock records", "description": "Read stock records and POS tag details.", "type": "action"},
            {"id": "stock.create", "name": "Add stock", "description": "Create new tagged stock pieces.", "type": "action"},
            {"id": "stock.edit", "name": "Edit stock details", "description": "Correct product, supplier, weight, and HUID details.", "type": "action", "risk": "high"},
            {"id": "stock.status", "name": "Change stock status", "description": "Reserve, release, or move stock through normal states.", "type": "action"},
            {"id": "stock.rfid", "name": "RFID operations", "description": "Encode, verify, and assign RFID/location data.", "type": "action", "risk": "high"},
            {"id": "stock.print", "name": "Print stock labels", "description": "Generate ZPL/TSPL and use the print queue.", "type": "action"},
            {"id": "stock.melt", "name": "Mark stock melted", "description": "Destroy a piece in ERP and release its HUID.", "type": "action", "risk": "critical"},
        ],
    },
    {
        "group": "Orders & Workshop",
        "description": "Customer orders, karigar assignment, delivery, templates, and payments.",
        "modules": [
            {"id": "orders", "name": "Order management", "description": "Create and manage customer orders and workshop work.", "type": "module"},
            {"id": "order_hub", "name": "Order dashboard", "description": "View order status and delivery workload.", "type": "module"},
            {"id": "order_hub_manager", "name": "Order manager dashboard", "description": "View full workshop and karigar workload.", "type": "module"},
        ],
    },
    {
        "group": "Cash, Reports & Exports",
        "description": "Cash flow, reports, KPIs, vouchers, and data exports.",
        "modules": [
            {"id": "cash_flow_read", "name": "Cash flow view", "description": "View cash flow without changing entries.", "type": "module"},
            {"id": "cash_flow", "name": "Cash flow management", "description": "Create, approve, reject, and delete cash entries.", "type": "module", "risk": "high"},
            {"id": "reports_my_only", "name": "Own reports", "description": "View reports scoped to the user's own work.", "type": "module"},
            {"id": "reports", "name": "Reports", "description": "Open the reports workspace.", "type": "module"},
            {"id": "reports_full", "name": "All-organisation reports", "description": "View staff-wide totals and business reports.", "type": "module", "risk": "high"},
            {"id": "today_summary", "name": "Today's KPI summary", "description": "View daily sales and pending totals.", "type": "module"},
            {"id": "export_center", "name": "Export centre", "description": "Download CSV, Excel, PDF, and invoice packs.", "type": "module", "risk": "high"},
            {"id": "voucher_generator", "name": "Voucher generator", "description": "Generate payment and receipt vouchers.", "type": "module"},
        ],
    },
    {
        "group": "System, Security & Utilities",
        "description": "Notifications, audit visibility, sessions, files, AI, and system tools.",
        "modules": [
            {"id": "notification_center", "name": "Notification centre", "description": "View operational notifications and approval alerts.", "type": "module"},
            {"id": "audit_logs_view", "name": "Audit trail", "description": "View system-wide activity and security history.", "type": "module", "risk": "high"},
            {"id": "biometric_auth", "name": "Biometric setup", "description": "Register face or fingerprint login on a device.", "type": "module"},
            {"id": "ai_services", "name": "AI services", "description": "Use voice, vision, and order extraction tools.", "type": "module"},
            {"id": "image_manager", "name": "Image manager", "description": "Manage Cloudflare R2 images and orphan checks.", "type": "module", "risk": "high"},
            {"id": "data_management", "name": "Data management", "description": "Use database administration utilities.", "type": "module", "risk": "critical"},
            {"id": "purge", "name": "Archive & purge", "description": "Run supplier archive and purge operations.", "type": "module", "risk": "critical"},
            {"id": "admin_hub", "name": "Admin control panel", "description": "Open administrative tools and health controls.", "type": "module", "risk": "critical"},
            {"id": "finance_hub", "name": "Finance dashboard", "description": "View confidential finance metrics.", "type": "module", "risk": "high"},
            {"id": "operations_hub", "name": "Operations dashboard", "description": "View store-wide operational metrics.", "type": "module", "risk": "high"},
            {"id": "analytics_hub", "name": "Analytics dashboard", "description": "View revenue and business analytics.", "type": "module", "risk": "high"},
            {"id": "system_hub", "name": "System dashboard", "description": "View database, backup, and infrastructure status.", "type": "module", "risk": "critical"},
            {"id": "whatsapp_integration", "name": "WhatsApp integration", "description": "Use WhatsApp messaging and receipt workflows.", "type": "module"},
            {"id": "customer_portal", "name": "Customer portal", "description": "Manage public order tracking workflows.", "type": "module"},
            {"id": "huid", "name": "HUID manager", "description": "Create and maintain HUID library records.", "type": "module"},
        ],
    },
]


PERMISSION_DEFINITIONS = {
    item["id"]: {**item, "group": group["group"]}
    for group in PERMISSION_GROUPS
    for item in group["modules"]
}


# Coarse modules grant the safe actions users historically received. Critical
# correction/deletion powers are deliberately not implied by a broad module.
COARSE_PERMISSION_GRANTS = {
    "pos": {"billing.create", "billing.finalize", "billing.manage_estimates"},
    "billing": {"billing.view", "billing.manage_estimates"},
    "billing.create": {"billing.view"},
    "billing.finalize": {"billing.view"},
    "billing.manage_estimates": {"billing.view"},
    "billing.edit_finalized": {"billing.view"},
    "billing.delete_finalized": {"billing.view"},
    "inventory": {
        "inventory_read", "inventory_write", "stock.view", "stock.create",
        "stock.edit", "stock.status", "stock.rfid", "stock.print",
    },
    "inventory_read": {"stock.view"},
    "stock_read": {"stock.view"},
    "inventory_write": {"stock.create", "stock.edit", "stock.status", "stock.rfid"},
    "stock_write": {"stock.create", "stock.edit", "stock.status", "stock.rfid"},
    "stock_print": {"stock.print"},
    "stock_delete": {"stock.delete"},
    "stock.create": {"stock.view"},
    "stock.edit": {"stock.view"},
    "stock.status": {"stock.view"},
    "stock.rfid": {"stock.view"},
    "stock.print": {"stock.view"},
    "stock.delete": {"stock.view"},
    "stock.melt": {"stock.view", "stock.status"},
}


# Granting a narrow capability must still reveal its parent workspace in React.
CAPABILITY_PARENT_MODULE = {
    "billing.view": "billing",
    "billing.create": "pos",
    "billing.finalize": "pos",
    "billing.manage_estimates": "billing",
    "billing.edit_finalized": "billing",
    "billing.delete_finalized": "billing",
    "stock.view": "inventory_read",
    "stock.create": "inventory_write",
    "stock.edit": "inventory_write",
    "stock.status": "inventory_write",
    "stock.rfid": "inventory_write",
    "stock.print": "stock_print",
    "stock.delete": "stock_delete",
    "stock.melt": "inventory_write",
}


ACCESS_PROFILES = [
    {
        "id": "cashier",
        "name": "Cashier / Billing",
        "description": "POS, invoices, customers, advances, and own daily work.",
        "recommended_role": "staff",
        "requires_approval": True,
        "permission_ids": [
            "billing.view", "billing.create", "billing.finalize",
            "billing.manage_estimates", "customers", "customer_finance",
            "today_summary", "voucher_generator",
        ],
    },
    {
        "id": "inventory_staff",
        "name": "Inventory Staff",
        "description": "Supplier lookup, stock entry, RFID, labels, HUID, and stock audits.",
        "recommended_role": "staff",
        "requires_approval": True,
        "permission_ids": [
            "suppliers", "stock.view", "stock.create", "stock.edit",
            "stock.status", "stock.rfid", "stock.print", "stock_audit", "huid",
        ],
    },
    {
        "id": "accounts_staff",
        "name": "Accounts Staff",
        "description": "Supplier entries, settlements, ledger, customer collections, and reports.",
        "recommended_role": "staff",
        "requires_approval": True,
        "permission_ids": [
            "suppliers", "jewellery", "settlements", "ledger", "customers",
            "customer_finance", "installments", "payment_reminders",
            "cash_flow_read", "reports_my_only", "voucher_generator",
        ],
    },
    {
        "id": "senior_manager",
        "name": "Senior Manager",
        "description": "Broad operational access without owner-only system and invoice repair tools.",
        "recommended_role": "manager",
        "requires_approval": False,
        "permission_ids": [
            "pos", "billing", "customers", "customer_finance", "installments",
            "payment_reminders", "suppliers", "jewellery", "settlements", "ledger",
            "approvals_manage", "inventory_read", "inventory_write", "stock_print",
            "stock_audit", "huid", "orders", "order_hub_manager", "cash_flow",
            "reports", "reports_full", "today_summary", "export_center",
            "voucher_generator", "notification_center", "biometric_auth", "ai_services",
        ],
    },
    {
        "id": "karigar",
        "name": "Karigar",
        "description": "Workshop assignments and biometric login only.",
        "recommended_role": "karigar",
        "requires_approval": True,
        "permission_ids": ["orders", "biometric_auth"],
    },
]


VALID_PERMISSION_IDS = frozenset(PERMISSION_DEFINITIONS)
ACCEPTED_PERMISSION_IDS = VALID_PERMISSION_IDS | frozenset(LEGACY_PERMISSION_ALIASES)


def normalize_permission_ids(permission_ids: Iterable[str] | None) -> list[str]:
    """Return canonical, deduplicated assigned permission IDs."""
    normalized: list[str] = []
    seen: set[str] = set()
    for raw in permission_ids or []:
        permission_id = str(raw or "").strip()
        if not permission_id:
            continue
        canonical = LEGACY_PERMISSION_ALIASES.get(permission_id, permission_id)
        if canonical not in seen:
            normalized.append(canonical)
            seen.add(canonical)
    return normalized


def assigned_permissions_for_user(user: dict | None) -> list[str]:
    if not user:
        return []
    assigned = set(normalize_permission_ids(user.get("allowed_modules", [])))
    if int(user.get("access_version") or 1) < 2:
        assigned.update(LEGACY_ROLE_BASELINES.get(user.get("role"), set()))
    return sorted(assigned)


def invalid_permission_ids(permission_ids: Iterable[str] | None) -> list[str]:
    return sorted({
        str(permission_id)
        for permission_id in permission_ids or []
        if str(permission_id) not in ACCEPTED_PERMISSION_IDS
    })


def expand_permission_ids(permission_ids: Iterable[str] | None) -> list[str]:
    """Expand legacy IDs, module grants, and capability parent workspaces."""
    assigned = set(normalize_permission_ids(permission_ids))
    effective = set(assigned)

    # Only explicitly assigned modules (and grants reached from them) expand
    # baseline capabilities. A parent workspace added solely for navigation must
    # not recursively unlock that workspace's other actions.
    pending = list(assigned)
    while pending:
        permission_id = pending.pop()
        for granted in COARSE_PERMISSION_GRANTS.get(permission_id, set()):
            if granted not in effective:
                effective.add(granted)
                pending.append(granted)

    for permission_id in tuple(effective):
        parent = CAPABILITY_PARENT_MODULE.get(permission_id)
        if parent:
            effective.add(parent)
    return sorted(effective)


def user_has_permission(user: dict | None, permission_id: str) -> bool:
    if not user:
        return False
    if user.get("role") == "admin":
        return True
    return permission_id in set(effective_permissions_for_user(user))


def effective_permissions_for_user(user: dict | None) -> list[str]:
    if not user:
        return []
    if user.get("role") == "admin":
        return sorted(VALID_PERMISSION_IDS)
    return expand_permission_ids(assigned_permissions_for_user(user))


def is_time_within_login_window(current_time: str, start_time: str, end_time: str) -> bool:
    """Support both daytime windows and overnight windows such as 20:00-06:00."""
    if start_time <= end_time:
        return start_time <= current_time <= end_time
    return current_time >= start_time or current_time <= end_time


def role_is_allowed(user_role: str, allowed_roles: Iterable[str]) -> bool:
    allowed = set(allowed_roles)
    if user_role == "manager" and "staff" in allowed:
        return True
    return user_role in allowed


def get_access_catalog() -> dict:
    return {
        "version": 2,
        "groups": PERMISSION_GROUPS,
        "profiles": ACCESS_PROFILES,
        "legacy_aliases": LEGACY_PERMISSION_ALIASES,
    }
