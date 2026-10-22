import asyncio
import inspect
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from starlette.requests import Request
from starlette.responses import JSONResponse


os.environ.setdefault(
    "JWT_SECRET_KEY",
    "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
)
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from server import CSRFMiddleware
from app.models.cash_flow import CashFlowEntryCreate
from app.models.settlement import Settlement, SettlementCreate
from app.routers import analytics, cash_flow, debits, gold_purchase, installments, ledger, orders, reports, settlements


def make_request(method="GET", path="/", headers=None):
    raw_headers = [
        (key.lower().encode("latin-1"), value.encode("latin-1"))
        for key, value in (headers or {}).items()
    ]
    return Request({
        "type": "http",
        "http_version": "1.1",
        "method": method,
        "scheme": "https",
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": b"",
        "headers": raw_headers,
        "client": ("127.0.0.1", 1234),
        "server": ("testserver", 443),
    })


def test_authenticated_delivery_management_requires_csrf_header():
    middleware = CSRFMiddleware(app=AsyncMock())
    request = make_request(
        method="POST",
        path="/api/delivery/settlements",
        headers={"cookie": "access_token=session-token"},
    )
    call_next = AsyncMock(return_value=JSONResponse({"ok": True}))

    response = asyncio.run(middleware.dispatch(request, call_next))

    assert response.status_code == 403
    call_next.assert_not_awaited()


def test_delivery_confirmation_with_csrf_header_remains_available():
    middleware = CSRFMiddleware(app=AsyncMock())
    request = make_request(
        method="POST",
        path="/api/delivery/settlement/public-token/confirm",
        headers={
            "cookie": "access_token=session-token",
            "X-Requested-With": "XMLHttpRequest",
        },
    )
    call_next = AsyncMock(return_value=JSONResponse({"ok": True}))

    response = asyncio.run(middleware.dispatch(request, call_next))

    assert response.status_code == 200
    call_next.assert_awaited_once()


def test_debit_firm_scope_includes_nj_records_in_ie1_owner_view():
    nj_query = debits._active_debit_query("debit-1", "NJ")
    ie1_query = debits._active_debit_query("debit-1", "IE1")

    assert {"firm_id": "NJ"} in ie1_query["$and"][0]["$or"]
    assert {"firm_id": "IE1"} in ie1_query["$and"][0]["$or"]
    assert {"firm_id": "NJ"} in nj_query["$and"][0]["$or"]
    assert {"firm_id": {"$exists": False}} in nj_query["$and"][0]["$or"]


def test_admin_archives_debit_without_deleting_payment_history(monkeypatch):
    debit = {
        "id": "debit-1",
        "customer_id": "customer-1",
        "customer_name": "Customer",
        "debit_amount": 100.0,
        "remaining_amount": 25.0,
        "firm_id": "NJ",
        "deleted_at": None,
    }
    customer_debits = SimpleNamespace(
        find_one=AsyncMock(return_value=debit),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    payments = SimpleNamespace(
        count_documents=AsyncMock(return_value=2),
        delete_many=AsyncMock(),
    )
    monkeypatch.setattr(
        debits.database,
        "db",
        SimpleNamespace(customer_debits=customer_debits, customer_debit_payments=payments),
    )
    monkeypatch.setattr(debits, "create_audit_log", AsyncMock())

    result = asyncio.run(debits.delete_customer_debit(
        request=make_request(method="DELETE", path="/api/customer-debits/debit-1"),
        debit_id="debit-1",
        firm_id="NJ",
        current_user={"id": "admin-1", "username": "admin", "role": "admin"},
    ))

    assert result["payments_retained"] == 2
    assert result["payments_deleted"] == 0
    payments.delete_many.assert_not_awaited()
    customer_debits.update_one.assert_awaited_once()


def test_cash_flow_uses_verified_request_firm_not_body_firm(monkeypatch):
    entries = SimpleNamespace(find_one=AsyncMock(return_value=None), insert_one=AsyncMock())
    users = SimpleNamespace(find_one=AsyncMock(return_value={"id": "cash-user", "is_active": True}))
    monkeypatch.setattr(cash_flow.database, "db", SimpleNamespace(
        cash_flow_entries=entries,
        cash_flow_users=users,
    ))
    monkeypatch.setattr(cash_flow, "check_module_access", AsyncMock(return_value=True))
    monkeypatch.setattr(cash_flow, "verify_firm_access", lambda firm_id, _request: firm_id)
    monkeypatch.setattr(cash_flow, "create_audit_log", AsyncMock())
    monkeypatch.setattr(cash_flow, "recalculate_user_balance", AsyncMock())

    asyncio.run(cash_flow.create_cash_flow_entry(
        request=make_request(method="POST", path="/api/cash-flow/entries"),
        entry_data=CashFlowEntryCreate(
            user_id="cash-user",
            entry_type="in",
            amount=500,
            firm_id="NJ",
        ),
        firm_id="IE1",
        current_user={"id": "admin-1", "username": "admin", "role": "admin"},
    ))

    inserted = entries.insert_one.await_args.args[0]
    assert inserted["firm_id"] == "IE1"


def test_schedule_rejects_payment_above_due_amount(monkeypatch):
    schedules = SimpleNamespace(
        find_one=AsyncMock(return_value={
            "id": "schedule-1",
            "plan_id": "plan-1",
            "due_amount": 100.0,
            "paid_amount": 80.0,
            "due_date": "2099-01-01",
        }),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(
        installments.database,
        "db",
        SimpleNamespace(installment_schedules=schedules),
    )

    with pytest.raises(installments.HTTPException, match="exceeds this schedule installment"):
        asyncio.run(installments._adjust_installment_schedule_payment(
            "schedule-1",
            "plan-1",
            30.0,
            "2026-08-25",
            session=SimpleNamespace(),
        ))

    schedules.update_one.assert_not_awaited()


class EmptyCursor:
    async def to_list(self, length=None):
        return []


class EmptyCollection:
    async def count_documents(self, _query):
        return 0

    def aggregate(self, _pipeline):
        return EmptyCursor()

    def find(self, _query):
        return EmptyCursor()


def test_monthly_report_passes_request_to_rate_limited_ledger(monkeypatch):
    request = make_request(path="/api/reports/monthly-summary")
    monkeypatch.setattr(
        reports.database,
        "db",
        SimpleNamespace(
            jewellery_entries=EmptyCollection(),
            settlements=EmptyCollection(),
        ),
    )

    from app.routers import ledger

    ledger_mock = AsyncMock(return_value=[])
    monkeypatch.setattr(ledger, "get_ledger", ledger_mock)

    result = asyncio.run(reports.get_monthly_summary(
        request=request,
        year=2026,
        month=8,
        current_user={"id": "admin-1", "username": "admin", "role": "admin"},
    ))

    assert result["period"] == "2026-08"
    ledger_mock.assert_awaited_once_with(
        request,
        {"id": "admin-1", "username": "admin", "role": "admin"},
        "NJ",
    )


def settlement_payload(amount=5.0):
    return SettlementCreate(
        supplier_id="supplier-1",
        supplier_name="Supplier One",
        settlement_type="fine_metal",
        amount=amount,
    )


def test_settlement_retry_replays_existing_record_before_new_voucher(monkeypatch):
    proposed = settlement_payload()
    existing = Settlement(**proposed.model_dump()).model_dump()
    existing.update({
        "voucher_number": "NJ/250826/001",
        "created_by": "admin",
        "idempotency_key": "settlement-key-1",
    })
    collection = SimpleNamespace(find_one=AsyncMock(return_value=existing))
    monkeypatch.setattr(
        settlements.database,
        "db",
        SimpleNamespace(settlements=collection),
    )
    voucher = AsyncMock()
    monkeypatch.setattr(settlements, "generate_voucher_number", voucher)

    result = asyncio.run(settlements.create_settlement(
        request=make_request(method="POST", path="/api/settlements"),
        settlement=proposed,
        idempotency_key="settlement-key-1",
        current_user={
            "id": "admin-1",
            "username": "admin",
            "full_name": "Admin",
            "role": "admin",
        },
    ))

    assert result.id == existing["id"]
    voucher.assert_not_awaited()


def test_settlement_retry_key_rejects_different_financial_details(monkeypatch):
    existing = Settlement(**settlement_payload(amount=5).model_dump()).model_dump()
    existing.update({"created_by": "admin", "idempotency_key": "settlement-key-1"})
    collection = SimpleNamespace(find_one=AsyncMock(return_value=existing))
    monkeypatch.setattr(
        settlements.database,
        "db",
        SimpleNamespace(settlements=collection),
    )

    with pytest.raises(settlements.HTTPException, match="different settlement details"):
        asyncio.run(settlements.create_settlement(
            request=make_request(method="POST", path="/api/settlements"),
            settlement=settlement_payload(amount=6),
            idempotency_key="settlement-key-1",
            current_user={
                "id": "admin-1",
                "username": "admin",
                "full_name": "Admin",
                "role": "admin",
            },
        ))


def test_supplier_purchase_delete_is_audited_soft_delete(monkeypatch):
    purchase = {
        "id": "purchase-1",
        "supplier_id": "supplier-1",
        "supplier_name": "Supplier One",
        "amount_paid": 1000.0,
        "invoice_number": "SUP-101",
    }
    purchases = SimpleNamespace(
        find_one_and_update=AsyncMock(return_value=purchase),
        delete_one=AsyncMock(),
    )
    monkeypatch.setattr(
        gold_purchase.database,
        "db",
        SimpleNamespace(supplier_purchases=purchases),
    )
    audit = AsyncMock()
    monkeypatch.setattr(gold_purchase, "create_audit_log", audit)

    result = asyncio.run(gold_purchase.delete_supplier_purchase(
        purchase_id="purchase-1",
        current_user={"id": "admin-1", "username": "admin", "role": "admin"},
    ))

    assert result["message"] == "Purchase archived"
    purchases.delete_one.assert_not_awaited()
    purchases.find_one_and_update.assert_awaited_once()
    audit.assert_awaited_once()


def test_order_pdf_query_is_bound_to_verified_firm(monkeypatch):
    order = {"id": "order-1", "order_number": "IE1-2026-0001", "firm_id": "IE1"}
    order_collection = SimpleNamespace(find_one=AsyncMock(return_value=order))
    monkeypatch.setattr(orders.database, "db", SimpleNamespace(orders=order_collection))
    verify = Mock(return_value="IE1")
    monkeypatch.setattr(orders, "verify_firm_access", verify)

    from app.services import pdf_generator
    monkeypatch.setattr(pdf_generator, "generate_order_receipt_pdf", lambda _order: b"pdf")

    response = asyncio.run(orders.generate_order_pdf(
        order_id="order-1",
        request=make_request(path="/api/orders/order-1/pdf"),
        firm_id="IE1",
        _={"id": "admin-1", "role": "admin"},
    ))

    assert response.body == b"pdf"
    verify.assert_called_once()
    query = order_collection.find_one.await_args.args[0]
    assert {"firm_id": "IE1"} in query["$or"]
    assert {"firm_id": "NJ"} in query["$or"]
    assert query["deleted_at"] is None


def test_payment_pdf_checks_parent_order_firm_scope(monkeypatch):
    payment = {
        "id": "payment-1",
        "order_id": "order-1",
        "receipt_number": "IE1-JC-1",
    }
    order = {"id": "order-1", "order_number": "IE1-2026-0001", "firm_id": "IE1"}
    payment_collection = SimpleNamespace(
        find_one=AsyncMock(return_value=payment),
        update_one=AsyncMock(),
    )
    order_collection = SimpleNamespace(find_one=AsyncMock(return_value=order))
    monkeypatch.setattr(
        orders.database,
        "db",
        SimpleNamespace(order_payments=payment_collection, orders=order_collection),
    )
    monkeypatch.setattr(orders, "verify_firm_access", Mock(return_value="IE1"))

    from app.services import pdf_generator
    monkeypatch.setattr(pdf_generator, "generate_jama_chitti_pdf", lambda _payment, _order: b"pdf")

    response = asyncio.run(orders.generate_payment_pdf(
        payment_id="payment-1",
        request=make_request(path="/api/order-payments/payment-1/pdf"),
        firm_id="IE1",
        _={"id": "admin-1", "role": "admin"},
    ))

    assert response.body == b"pdf"
    query = order_collection.find_one.await_args.args[0]
    assert {"firm_id": "IE1"} in query["$or"]
    assert {"firm_id": "NJ"} in query["$or"]
    assert query["deleted_at"] is None


def test_firm_scoped_reads_require_verified_context():
    staff_report_source = inspect.getsource(reports.get_staff_invoice_report)
    ledger_source = inspect.getsource(ledger.get_ledger)
    supplier_ledger_source = inspect.getsource(ledger.get_supplier_ledger)
    recent_activity_source = inspect.getsource(analytics.get_recent_activity)

    for source in (staff_report_source, ledger_source, supplier_ledger_source, recent_activity_source):
        assert "verify_firm_access" in source
        assert "firm_scope_filter" in source
    assert "firm_id: str = Query(\"NJ\"" in staff_report_source


def test_financial_analytics_exclude_soft_deleted_records():
    dashboard_source = inspect.getsource(analytics.get_dashboard_metrics)
    top_supplier_source = inspect.getsource(analytics.get_top_suppliers)
    finance_source = inspect.getsource(analytics.get_finance_metrics)
    operations_source = inspect.getsource(analytics.get_operations_metrics)

    assert "firm_filter" in dashboard_source
    assert "dashboard_metrics:{verified_firm_id}" in dashboard_source
    assert "deleted_at" in top_supplier_source
    assert '"deleted_at": None, **firm_filter' in finance_source
    assert '{"entry_date": {"$gte": today_start}, "deleted_at": None, **firm_scope}' in operations_source
