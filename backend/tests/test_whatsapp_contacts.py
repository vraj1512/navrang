"""Contacts directory: firm scoping, dedupe and the four reads that build it.

The directory is a join of invoices, the inbound event log, opt-outs and Meta's
reachability record. A bug here shows the wrong firm's customers or drops a
customer who exists under two phone shapes, so the firm boundary and the
normalisation are pinned with fakes rather than a live database.
"""

import asyncio
import os
from types import SimpleNamespace

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app import database
from app.routers import whatsapp_contacts as contacts
from app.services.whatsapp_campaigns import audience_filter
from app.services.whatsapp_inbox_service import thread_key


# --------------------------------------------------------------------------
# A tiny in-process Mongo stand-in. It understands exactly the operators the
# router builds: $and, $or, $in, $exists, and scalar (or None) equality.
# --------------------------------------------------------------------------
def _matches(doc, query):
    if not query:
        return True
    for key, condition in query.items():
        if key == "$and":
            if not all(_matches(doc, clause) for clause in condition):
                return False
        elif key == "$or":
            if not any(_matches(doc, clause) for clause in condition):
                return False
        else:
            value = doc.get(key)
            if isinstance(condition, dict):
                if "$in" in condition:
                    if value not in condition["$in"]:
                        return False
                elif "$exists" in condition:
                    if condition["$exists"] != (key in doc):
                        return False
                else:
                    return False
            elif value != condition:
                return False
    return True


class _Cursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def __aiter__(self):
        return self._iterate()

    async def _iterate(self):
        for doc in self._docs:
            yield doc


class _Collection:
    def __init__(self, docs):
        self.docs = list(docs)

    def find(self, query=None, projection=None):  # noqa: ARG002 - projection ignored
        return _Cursor([doc for doc in self.docs if _matches(doc, query or {})])


# NJ invoices, one IE1 invoice, and a legacy untagged invoice sharing NJ's
# phone under the 0-prefixed shape.
INVOICES = [
    {
        "firm_id": "NJ",
        "customer_whatsapp": "+919429159819",
        "customer_name": "Ramesh Patel",
        "customer_city": "Surat",
        "created_at": "2026-01-10T10:00:00",
        "grand_total": 1000,
    },
    {
        # Legacy row with no firm_id at all: NJ owns it, IE1 must never see it.
        # Same person again, this time under the 0-prefixed phone and a blank
        # name, dated later so "latest non-empty" has to survive it.
        "customer_whatsapp": "09429159819",
        "customer_name": "",
        "customer_city": "",
        "created_at": "2026-02-15T10:00:00",
        "grand_total": 500,
    },
    {
        "firm_id": "IE1",
        "customer_whatsapp": "9876543210",
        "customer_name": "IE Customer",
        "created_at": "2026-02-01T10:00:00",
        "grand_total": 2000,
    },
    {
        "firm_id": "NJ",
        "customer_phone": "9123456789",
        "customer_name": "Sita Shah",
        "customer_city": "Rajkot",
        "created_at": "2026-03-01T10:00:00",
        "grand_total": 300,
    },
]

EVENTS = [
    {
        "kind": "inbound",
        "phone_key": "9429159819",
        "received_at": "2026-03-05T09:00:00",
        "text": "Hello sir",
    },
    {
        # Legacy raw form: Meta's 91-prefixed string, no phone_key. Must still
        # resolve to the 9123456789 contact.
        "kind": "inbound",
        "phone": "919123456789",
        "received_at": "2026-03-06T09:00:00",
        "text": "Need a ring",
    },
    {
        # A delivery receipt, not a message: must not count as a chat.
        "kind": "status",
        "phone_key": "9123456789",
        "received_at": "2026-03-07T09:00:00",
        "text": "",
    },
]

OPTOUTS = [{"phone": "9429159819", "reason": "STOP"}]

NUMBERS = [
    {"phone": "9123456789", "has_whatsapp": True, "wa_name": "Sita"},
    {"phone": "9876543210", "has_whatsapp": True, "undeliverable": True, "wa_name": "IE"},
]


def _fake_db(invoices, events, optouts, numbers):
    return SimpleNamespace(
        invoices=_Collection(invoices),
        whatsapp_events=_Collection(events),
        whatsapp_optouts=_Collection(optouts),
        whatsapp_numbers=_Collection(numbers),
    )


@pytest.fixture
def directory(monkeypatch):
    """Full fakes, so the router query path runs without Mongo."""
    monkeypatch.setattr(
        database, "db", _fake_db(INVOICES, EVENTS, OPTOUTS, NUMBERS)
    )
    return contacts


def _load(router, firm_id="NJ", q=None, limit=100, filter="all"):
    return asyncio.run(router.load_contacts(firm_id, q, limit, filter))


def _by_phone(result):
    return {row["phone"]: row for row in result["contacts"]}


# --------------------------------------------------------------------------
# Firm scoping
# --------------------------------------------------------------------------
def test_nj_includes_the_legacy_untagged_invoice(directory):
    result = _load(directory, firm_id="NJ")
    phones = _by_phone(result)
    assert "9429159819" in phones
    assert "9123456789" in phones
    # The untagged invoice collapsed into the same person.
    assert phones["9429159819"]["invoice_count"] == 2


def test_ie1_never_sees_the_untagged_or_nj_rows(directory):
    result = _load(directory, firm_id="IE1")
    phones = _by_phone(result)
    assert set(phones) == {"9876543210"}
    assert result["counts"]["total"] == 1


def test_audience_filter_is_the_firm_scope_used(directory):
    # Guard the wiring: the directory must use the same clause as campaigns.
    nj = audience_filter("NJ")
    assert {"firm_id": None} in nj["$or"]
    assert audience_filter("IE1") == {"firm_id": "IE1"}


# --------------------------------------------------------------------------
# Dedupe across phone shapes
# --------------------------------------------------------------------------
def test_same_phone_collapses_across_invoices(directory):
    row = _by_phone(_load(directory, firm_id="NJ"))["9429159819"]
    assert row["invoice_count"] == 2
    assert row["total_spend"] == 1500.0
    assert row["last_invoice_at"] == "2026-02-15T10:00:00"


def test_latest_non_empty_name_and_city_win(directory):
    row = _by_phone(_load(directory, firm_id="NJ"))["9429159819"]
    # The newest invoice had a blank name/city; the earlier, filled one wins.
    assert row["name"] == "Ramesh Patel"
    assert row["city"] == "Surat"


def test_thread_key_normalises_the_shapes():
    assert thread_key("+919429159819") == "9429159819"
    assert thread_key("09429159819") == "9429159819"
    assert thread_key("919429159819") == "9429159819"


# --------------------------------------------------------------------------
# Opt-outs and reachability
# --------------------------------------------------------------------------
def test_optout_is_flagged_with_its_reason(directory):
    row = _by_phone(_load(directory, firm_id="NJ"))["9429159819"]
    assert row["opted_out"] is True
    assert row["optout_reason"] == "STOP"


def test_reachability_and_undeliverable_come_from_numbers(directory):
    rows = _by_phone(_load(directory, firm_id="IE1"))
    assert rows["9876543210"]["has_whatsapp"] is True
    assert rows["9876543210"]["undeliverable"] is True


def test_counts_describe_the_directory(directory):
    counts = _load(directory, firm_id="NJ")["counts"]
    assert counts == {"total": 2, "opted_out": 1, "on_whatsapp": 1, "chatted": 2}


# --------------------------------------------------------------------------
# Inbound matching, including legacy raw rows
# --------------------------------------------------------------------------
def test_legacy_raw_91_event_matches_the_contact(directory):
    row = _by_phone(_load(directory, firm_id="NJ"))["9123456789"]
    assert row["last_inbound_at"] == "2026-03-06T09:00:00"
    assert row["last_text"] == "Need a ring"


def test_status_receipts_are_not_chats(directory):
    # If the status event leaked in, it is newer than the inbound one.
    row = _by_phone(_load(directory, firm_id="NJ"))["9123456789"]
    assert row["last_inbound_at"] == "2026-03-06T09:00:00"


def test_no_inbound_leaves_the_contact_unread(directory):
    row = _by_phone(_load(directory, firm_id="IE1"))["9876543210"]
    assert row["last_inbound_at"] is None
    assert row["last_text"] == ""


# --------------------------------------------------------------------------
# Search and filters
# --------------------------------------------------------------------------
def test_q_matches_the_name(directory):
    phones = _by_phone(_load(directory, firm_id="NJ", q="sita"))
    assert set(phones) == {"9123456789"}


def test_q_matches_a_partial_phone(directory):
    assert set(_by_phone(_load(directory, firm_id="NJ", q="9429"))) == {"9429159819"}


def test_q_matches_a_formatted_phone(directory):
    assert set(_by_phone(_load(directory, firm_id="NJ", q="+91 94291 59819"))) == {
        "9429159819"
    }


def test_filter_opted_out(directory):
    result = _load(directory, firm_id="NJ", filter="opted_out")
    assert set(_by_phone(result)) == {"9429159819"}
    # Counts ignore the filter, so the chips keep their sizes.
    assert result["counts"]["total"] == 2


def test_filter_on_whatsapp(directory):
    assert set(_by_phone(_load(directory, firm_id="NJ", filter="on_whatsapp"))) == {
        "9123456789"
    }


def test_filter_chatted(directory):
    assert set(_by_phone(_load(directory, firm_id="NJ", filter="chatted"))) == {
        "9429159819",
        "9123456789",
    }


def test_filter_is_echoed_back(directory):
    assert _load(directory, firm_id="NJ", filter="chatted")["filter"] == "chatted"


def test_limit_caps_the_returned_rows(directory):
    result = _load(directory, firm_id="NJ", limit=1)
    assert len(result["contacts"]) == 1
    assert result["counts"]["total"] == 2


# --------------------------------------------------------------------------
# Empty data
# --------------------------------------------------------------------------
def test_empty_directory_is_safe(monkeypatch):
    monkeypatch.setattr(database, "db", _fake_db([], [], [], []))
    result = asyncio.run(contacts.load_contacts("NJ", None, 100, "all"))
    assert result["contacts"] == []
    assert result["counts"] == {"total": 0, "opted_out": 0, "on_whatsapp": 0, "chatted": 0}
    assert result["filter"] == "all"


def test_invoices_without_a_valid_phone_are_ignored(directory, monkeypatch):
    monkeypatch.setattr(
        database,
        "db",
        _fake_db(
            [{"firm_id": "NJ", "customer_phone": "12345", "created_at": "2026-01-01T00:00:00"}],
            [],
            [],
            [],
        ),
    )
    result = asyncio.run(contacts.load_contacts("NJ", None, 100, "all"))
    assert result["contacts"] == []


def test_build_contacts_tolerates_missing_collections():
    result = contacts.build_contacts([], None, None, None)
    assert result["contacts"] == []
    assert result["counts"]["total"] == 0
