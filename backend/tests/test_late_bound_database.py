import asyncio
import importlib.util
import os
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytz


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

from app import database


APP_DIR = Path(__file__).resolve().parents[1] / "app"


def load_module(name, relative_path):
    spec = importlib.util.spec_from_file_location(name, APP_DIR / relative_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def undecorated(function):
    return getattr(function, "__wrapped__", function)


def test_scheduler_observes_database_connected_after_module_import(monkeypatch):
    monkeypatch.setattr(database, "db", None)
    jobs = load_module("late_bound_scheduler_jobs", "scheduler/jobs.py")

    reminders = SimpleNamespace(
        find_one_and_update=AsyncMock(return_value=None),
    )
    monkeypatch.setattr(database, "db", {"payment_reminders": reminders})

    created = asyncio.run(jobs.create_reminder_atomic(
        "payment_reminders",
        {"schedule_id": "schedule-1"},
        {"id": "reminder-1"},
    ))

    assert created is True
    reminders.find_one_and_update.assert_awaited_once()


def test_scheduler_uses_ist_business_date_with_late_bound_database(monkeypatch):
    monkeypatch.setattr(database, "db", None)
    jobs = load_module("late_bound_scheduler_dates", "scheduler/jobs.py")

    installment_plans = SimpleNamespace(
        update_many=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    customer_debits = SimpleNamespace(
        update_many=AsyncMock(return_value=SimpleNamespace(modified_count=2)),
    )
    monkeypatch.setattr(
        database,
        "db",
        SimpleNamespace(
            installment_plans=installment_plans,
            customer_debits=customer_debits,
        ),
    )
    ist = pytz.timezone("Asia/Kolkata")
    monkeypatch.setattr(
        jobs,
        "get_ist_now",
        lambda: ist.localize(datetime(2026, 7, 23, 0, 15)),
    )

    asyncio.run(undecorated(jobs.update_overdue_statuses)())

    installment_query = installment_plans.update_many.await_args.args[0]
    debit_query = customer_debits.update_many.await_args.args[0]
    assert installment_query["end_date"] == {"$lt": "2026-07-23"}
    assert debit_query["due_date"] == {"$lt": "2026-07-23"}


def test_customer_portal_observes_database_connected_after_module_import(monkeypatch):
    monkeypatch.setattr(database, "db", None)
    portal = load_module("late_bound_customer_portal", "routers/customer_portal.py")

    orders = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "order-1",
        "order_number": "NJ-2026-0001",
        "customer_name": "Test Customer",
        "customer_phone": "9876543210",
        "status": "booked",
        "grand_total": 10000,
    }))
    monkeypatch.setattr(database, "db", SimpleNamespace(orders=orders))
    request = portal.TrackOrderRequest(
        order_number="nj-2026-0001",
        customer_phone="9876543210",
    )

    result = asyncio.run(undecorated(portal.track_order)(
        request=SimpleNamespace(),
        track_request=request,
    ))

    assert result["success"] is True
    assert result["order_summary"]["order_number"] == "NJ-2026-0001"
    orders.find_one.assert_awaited_once()
