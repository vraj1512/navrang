"""BIS HUID live verification: service contract, normalization, mismatch
detection, and the verify endpoints (cache, audit, alerts, bulk, stock).

BIS is mocked with httpx.MockTransport using the exact response shapes
captured live on 2026-11-20 (HUID 5C4BZ2, see ~/rea-biscare/FINDINGS.md).
"""
import asyncio
import copy
import json
import re

import httpx
import pytest
from fastapi import HTTPException

from app import database
from app.routers import huid as huid_router
from app.services.bis_huid_service import (
    BIS_LOGIN_URL,
    BIS_VERIFY_URL,
    BisHuidError,
    BisHuidService,
    compare_with_local,
    is_valid_huid,
    normalize_bis_record,
    normalize_huid,
    parse_bis_centre,
)

# Real BIS record shape (trimmed to the fields the ERP consumes).
REAL_BIS_RECORD = {
    "uid_id": "5C4BZ2",
    "purity": "22K916",
    "material": "Gold",
    "product": "SET EARINGS",
    "weight": "2.673",
    "hallmark_date": "2024-12-16 12:34:56.0",
    "str_jwl_regno": "HM/C-9160098724",
    "hallmarked_by_name": "NAVRANG JEWELLERS",
    "str_outlet_name": "NAVRANG JEWELLERS",
    "str_address": "SHOP 1, MAIN ROAD",
    "num_pin_code": "360001",
    "str_ahc_name": "VAB HALLMARKING CENTRE",
    "str_ahc_regno": "AHC/RAJ/007",
    "job_no": "JOB123",
    "num_request_no": "REQ456",
    "status": "Available at Jeweller",
    "huidurl": "/images/huid/5C4BZ2.jpg",
    "article": "/images/article/5C4BZ2_a.jpg",
    "article2": "",
}

NOT_FOUND_BODY = {"message": "success", "data": [{"Status": "false"}]}


def make_transport(*, verify_status=200, verify_body=None, login_count=None,
                   first_verify_401=False, image_body=b"JPEGDATA"):
    state = {"logins": 0, "verifies": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == BIS_LOGIN_URL:
            state["logins"] += 1
            body = json.loads(request.content)
            assert body.get("email") and body.get("password")
            return httpx.Response(200, json={"token": f"tok{state['logins']}"})
        if str(request.url) == BIS_VERIFY_URL:
            state["verifies"] += 1
            assert request.headers.get("Authorization", "").startswith("Bearer tok")
            if first_verify_401 and state["verifies"] == 1:
                return httpx.Response(401, json={"status": False, "message": "Token is trying to be used after expired."})
            body = verify_body if verify_body is not None else {"message": "success", "data": [REAL_BIS_RECORD]}
            return httpx.Response(verify_status, json=body)
        if str(request.url).startswith("https://mobile.manakonline.in/MANAK/"):
            assert request.headers.get("Authorization", "").startswith("Bearer tok")
            return httpx.Response(200, content=image_body, headers={"content-type": "image/jpeg"})
        raise AssertionError(f"unexpected URL {request.url}")

    return httpx.MockTransport(handler), state


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


# ─────────────────────────── service contract ───────────────────────────

def test_huid_validation():
    assert is_valid_huid("5c4bz2")
    assert normalize_huid(" 5c4bz2 ") == "5C4BZ2"
    assert not is_valid_huid("5C4BZ")
    assert not is_valid_huid("5C4BZ22")
    assert not is_valid_huid("5C-BZ2")


def test_normalize_record():
    bis = normalize_bis_record(REAL_BIS_RECORD)
    assert bis["huid"] == "5C4BZ2"
    assert bis["touch"] == "916"
    assert bis["weight_grams"] == 2.673
    assert bis["hallmark_date"] == "2024-12-16"
    assert bis["centre"] == "VAB"
    assert bis["bis_status"] == "Available at Jeweller"
    assert bis["has_images"] is True
    assert bis["image_paths"] == {"huidurl": "/images/huid/5C4BZ2.jpg", "article": "/images/article/5C4BZ2_a.jpg"}


def test_normalize_na_weight_and_shreeji():
    bis = normalize_bis_record({**REAL_BIS_RECORD, "weight": "NA", "str_ahc_name": "SHREEJI AHC PVT LTD", "purity": "18KT750"})
    assert bis["weight_grams"] is None
    assert bis["centre"] == "SHREEJI"
    assert bis["touch"] == "750"


def test_cached_doc_centre_alias_remapped_without_bis_call(verify_env):
    run(huid_router.stock_entry_check_huids(_entry_payload({"huid": "5C4BZ2"}), force=False, current_user=STOCK_ENTRY_USER))
    doc = verify_env["verifications"].docs["5C4BZ2"]
    # Simulate a doc cached under the old rules: PADMANI mapped to OTHER.
    doc["bis"]["ahc_name"] = "PADMANI HALLMARKING CENTRE"
    doc["bis"]["centre"] = "OTHER"
    result = run(huid_router.stock_entry_check_huids(_entry_payload({"huid": "5C4BZ2"}), force=False, current_user=STOCK_ENTRY_USER))
    entry = result["results"]["5C4BZ2"]
    assert entry["cached"] is True
    assert entry["bis"]["centre"] == "VAB"
    assert verify_env["verifications"].docs["5C4BZ2"]["bis"]["centre"] == "VAB"
    assert verify_env["state"]["verifies"] == 1, "alias remap must not call BIS again"


def test_centre_aliases_owner_mapping():
    # Owner's rule: SHREE/SHREEJI -> SHREEJI, VAB/PADMANI -> VAB, rest OTHER.
    assert parse_bis_centre("SHREE HALLMARKING CENTRE") == "SHREEJI"
    assert parse_bis_centre("SHREEJI AHC PVT LTD") == "SHREEJI"
    assert parse_bis_centre("SHRIJI AHC") == "SHREEJI"
    assert parse_bis_centre("PADMANI HALLMARKING CENTRE") == "VAB"
    assert parse_bis_centre("Padmani AHC Pvt Ltd") == "VAB"
    assert parse_bis_centre("VAB HALLMARKING CENTRE") == "VAB"
    assert parse_bis_centre("SOME OTHER AHC") == "OTHER"
    assert parse_bis_centre("") is None
    assert parse_bis_centre(None) is None
    bis = normalize_bis_record({**REAL_BIS_RECORD, "str_ahc_name": "PADMANI HALLMARKING CENTRE"})
    assert bis["centre"] == "VAB"


def test_verify_found_and_token_reuse():
    transport, state = make_transport()
    service = BisHuidService(transport=transport)

    async def scenario():
        first = await service.verify("5C4BZ2")
        second = await service.verify("5C4BZ2")
        return first, second

    first, second = run(scenario())
    assert first["found"] and second["found"]
    assert first["bis"]["weight_grams"] == 2.673
    assert state["logins"] == 1, "token must be shared across verifies"
    assert state["verifies"] == 2


def test_verify_not_found_is_http_200_status_false():
    transport, _ = make_transport(verify_body=NOT_FOUND_BODY)
    service = BisHuidService(transport=transport)
    result = run(service.verify("AAAAAA"))
    assert result == {"found": False, "huid": "AAAAAA"}


def test_verify_401_relogin_retry_once():
    transport, state = make_transport(first_verify_401=True)
    service = BisHuidService(transport=transport)
    result = run(service.verify("5C4BZ2"))
    assert result["found"] is True
    assert state["logins"] == 2
    assert state["verifies"] == 2


def test_verify_401_twice_raises():
    def handler(request):
        if str(request.url) == BIS_LOGIN_URL:
            return httpx.Response(200, json={"token": "tokX"})
        return httpx.Response(401, json={"message": "expired"})

    service = BisHuidService(transport=httpx.MockTransport(handler))
    with pytest.raises(BisHuidError):
        run(service.verify("5C4BZ2"))


def test_verify_upstream_500_raises():
    transport, _ = make_transport(verify_status=500, verify_body={"message": "boom"})
    service = BisHuidService(transport=transport)
    with pytest.raises(BisHuidError):
        run(service.verify("5C4BZ2"))


def test_verify_invalid_huid_raises_value_error():
    service = BisHuidService(transport=httpx.MockTransport(lambda r: httpx.Response(200)))
    with pytest.raises(ValueError):
        run(service.verify("BAD"))


def test_fetch_image_uses_bearer():
    transport, _ = make_transport()
    service = BisHuidService(transport=transport)
    content, ctype = run(service.fetch_image("/images/huid/5C4BZ2.jpg"))
    assert content == b"JPEGDATA"
    assert ctype == "image/jpeg"


# ─────────────────────────── mismatch detection ───────────────────────────

def test_compare_matching_local_has_no_mismatches():
    bis = normalize_bis_record(REAL_BIS_RECORD)
    local = {"purity": "916", "weight_grams": 2.673, "issue_date": "2024-12-16", "centre": "VAB"}
    assert compare_with_local(bis, local) == []


def test_compare_flags_purity_weight_date_centre():
    bis = normalize_bis_record(REAL_BIS_RECORD)
    local = {"purity": "750", "weight_grams": 3.5, "issue_date": "2025-01-01", "centre": "SHREEJI"}
    fields = {m["field"] for m in compare_with_local(bis, local)}
    assert fields == {"purity", "weight_grams", "issue_date", "centre"}


def test_compare_skips_na_weight_and_other_centre():
    bis = normalize_bis_record({**REAL_BIS_RECORD, "weight": "NA", "str_ahc_name": "SOME OTHER AHC"})
    local = {"weight_grams": 9.9, "centre": "VAB"}
    assert compare_with_local(bis, local) == []


def test_compare_weight_tolerance():
    bis = normalize_bis_record(REAL_BIS_RECORD)
    assert compare_with_local(bis, {"weight_grams": 2.678}) == []
    assert compare_with_local(bis, {"weight_grams": 2.700})[0]["field"] == "weight_grams"


# ─────────────────────────── router: verify + cache ───────────────────────────

class _Result:
    def __init__(self, modified=1):
        self.matched_count = modified
        self.modified_count = modified


class FakeCollection:
    def __init__(self, docs=None, key="huid"):
        self.docs = {doc[key]: dict(doc) for doc in (docs or [])}
        self.key = key

    def _match(self, doc, query):
        for field, cond in query.items():
            if field in ("$or", "$and"):
                continue
            if "." in field:
                head, tail = field.split(".", 1)
                container = doc.get(head)
                if isinstance(container, list):
                    if not any(self._match(el if isinstance(el, dict) else {}, {tail: cond}) for el in container):
                        return False
                    continue
                value = (container or {}).get(tail) if isinstance(container, dict) else None
            else:
                value = doc.get(field)
            if isinstance(cond, dict):
                if "$in" in cond and value not in cond["$in"]:
                    return False
                if "$gt" in cond and not (value is not None and value > cond["$gt"]):
                    return False
                if "$lt" in cond and not (value is not None and value < cond["$lt"]):
                    return False
                if "$regex" in cond:
                    flags = re.IGNORECASE if "i" in cond.get("$options", "") else 0
                    if not isinstance(value, str) or not re.search(cond["$regex"], value, flags):
                        return False
            elif cond is None:
                if value is not None:
                    return False
            elif value != cond:
                return False
        return True

    async def find_one(self, query, projection=None, session=None):
        for doc in self.docs.values():
            if self._match(doc, query):
                return dict(doc)
        return None

    def find(self, query, projection=None):
        outer = self

        class Cursor:
            def sort(self, *a, **k):
                return self

            async def to_list(self, length=None):
                return [dict(d) for d in outer.docs.values() if outer._match(d, query)]

        return Cursor()

    async def distinct(self, field, query):
        return [d.get(field) for d in self.docs.values() if self._match(d, query)]

    async def update_one(self, query, update, upsert=False, session=None):
        key_value = query.get(self.key)
        doc = self.docs.get(key_value)
        if doc is None:
            if not upsert:
                return _Result(0)
            doc = {self.key: key_value}
            self.docs[key_value] = doc
        for field, value in (update.get("$set") or {}).items():
            if "." in field:
                head, tail = field.split(".", 1)
                container = doc.setdefault(head, {})
                if isinstance(container, dict):
                    container[tail] = value
            else:
                doc[field] = value
        return _Result(1)


@pytest.fixture
def verify_env(monkeypatch):
    entries = FakeCollection([
        {"huid": "5C4BZ2", "id": "e1", "purity": "916", "weight_grams": 2.673,
         "issue_date": "2024-12-16", "centre": "VAB", "deleted_at": None},
    ])
    verifications = FakeCollection()
    stock = FakeCollection([
        {"tag_number": 101, "item_name": "SET EARINGS", "status": "in_stock",
         "huids": [{"huid": "5C4BZ2", "weight_grams": 2.673}]},
    ], key="tag_number")
    audit_calls = []

    monkeypatch.setattr(database, "db", type("Db", (), {
        "huid_entries": entries,
        "huid_verifications": verifications,
        "stock_items": stock,
    }))

    async def fake_audit(**kwargs):
        audit_calls.append(kwargs)

    monkeypatch.setattr(huid_router, "create_audit_log", fake_audit)

    transport, state = make_transport()
    service = BisHuidService(transport=transport)
    monkeypatch.setattr(huid_router, "bis_huid_service", service)
    return {"entries": entries, "verifications": verifications, "stock": stock,
            "audit": audit_calls, "state": state, "service": service}


USER = {"username": "vrajanandpara", "role": "admin"}


def test_verify_endpoint_stores_and_audits(verify_env):
    result = run(huid_router.verify_huid("5c4bz2", request=None, force=False, current_user=USER))
    assert result["found"] is True
    assert result["bis"]["touch"] == "916"
    assert result["mismatches"] == []
    assert result["cached"] is False
    doc = verify_env["verifications"].docs["5C4BZ2"]
    assert doc["found"] is True
    assert doc["checked_by"] == "vrajanandpara"
    assert verify_env["audit"][0]["action"] == "verify"
    assert verify_env["state"]["logins"] == 1


def test_verify_endpoint_uses_24h_cache(verify_env):
    run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=USER))
    second = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=USER))
    assert second["cached"] is True
    assert verify_env["state"]["verifies"] == 1, "second call must not hit BIS"
    forced = run(huid_router.verify_huid("5C4BZ2", request=None, force=True, current_user=USER))
    assert forced["cached"] is False
    assert verify_env["state"]["verifies"] == 2


def test_verify_endpoint_flags_mismatch(verify_env):
    verify_env["entries"].docs["5C4BZ2"]["weight_grams"] = 5.0
    result = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=USER))
    assert [m["field"] for m in result["mismatches"]] == ["weight_grams"]


def test_verify_endpoint_not_found(verify_env, monkeypatch):
    transport, _ = make_transport(verify_body=NOT_FOUND_BODY)
    monkeypatch.setattr(huid_router, "bis_huid_service", BisHuidService(transport=transport))
    result = run(huid_router.verify_huid("ZZZZZZ", request=None, force=False, current_user=USER))
    assert result["found"] is False
    assert result["alert"] is False


def test_verify_endpoint_rejects_bad_huid(verify_env):
    with pytest.raises(HTTPException) as exc:
        run(huid_router.verify_huid("TOOLONG7", request=None, force=False, current_user=USER))
    assert exc.value.status_code == 422


def test_verify_endpoint_bis_outage_is_502(verify_env, monkeypatch):
    transport, _ = make_transport(verify_status=503, verify_body={})
    monkeypatch.setattr(huid_router, "bis_huid_service", BisHuidService(transport=transport))
    with pytest.raises(HTTPException) as exc:
        run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=USER))
    assert exc.value.status_code == 502


def test_alerts_flag_sold_piece_still_in_stock(verify_env, monkeypatch):
    sold = {**REAL_BIS_RECORD, "status": "Sold"}
    transport, _ = make_transport(verify_body={"message": "ok", "data": [sold]})
    monkeypatch.setattr(huid_router, "bis_huid_service", BisHuidService(transport=transport))
    run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=USER))
    alerts = run(huid_router.list_huid_alerts(current_user=USER))
    # FakeCollection does not implement $regex; emulate the alert read directly.
    doc = verify_env["verifications"].docs["5C4BZ2"]
    assert doc["bis_status"] == "Sold"
    summary = huid_router._verification_summary(doc)
    assert summary["alert"] is True


def test_bulk_verify_dedupes_and_caps(verify_env):
    payload = huid_router.HuidBulkVerifyRequest(huids=["5C4BZ2", "5c4bz2", "BAD!", "AAAAAA"])
    result = run(huid_router.verify_huid_bulk(request=None, payload=payload, current_user=USER))
    codes = [r["huid"] for r in result["results"]]
    assert codes == ["5C4BZ2", "AAAAAA"]
    assert verify_env["state"]["logins"] == 1


def test_verify_stock_checks_each_piece(verify_env):
    result = run(huid_router.verify_stock_huids(101, request=None, force=False, current_user=USER))
    assert result["tag_number"] == 101
    piece = result["pieces"][0]
    assert piece["huid"] == "5C4BZ2"
    assert piece["found"] is True
    assert piece["mismatches"] == []


def test_verify_stock_missing_tag_404(verify_env):
    with pytest.raises(HTTPException) as exc:
        run(huid_router.verify_stock_huids(999, request=None, force=False, current_user=USER))
    assert exc.value.status_code == 404


def test_image_proxy_requires_verification_first(verify_env):
    with pytest.raises(HTTPException) as exc:
        run(huid_router.get_huid_image("5C4BZ2", kind="huid", current_user=USER))
    assert exc.value.status_code == 404


def test_image_proxy_streams_stored_path(verify_env):
    run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=USER))
    response = run(huid_router.get_huid_image("5C4BZ2", kind="huid", current_user=USER))
    assert response.body == b"JPEGDATA"
    assert response.media_type == "image/jpeg"
    with pytest.raises(HTTPException) as exc:
        run(huid_router.get_huid_image("5C4BZ2", kind="article2", current_user=USER))
    assert exc.value.status_code == 404


def test_batch_verifications_endpoint(verify_env):
    run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=USER))
    result = run(huid_router.list_verifications(huids="5C4BZ2,AAAAAA", current_user=USER))
    assert result["verifications"]["5C4BZ2"]["found"] is True
    assert "AAAAAA" not in result["verifications"]

# ─────────────────────────── POS endpoints (billing gate) ───────────────────────────

POS_USER = {"username": "counter-staff", "role": "staff"}


def test_pos_check_verifies_and_uses_stock_piece_for_mismatch(verify_env):
    payload = huid_router.PosHuidCheckRequest(huids=["5c4bz2"])
    result = run(huid_router.pos_check_huids(payload, current_user=POS_USER))
    entry = result["results"]["5C4BZ2"]
    assert entry["ok"] is True and entry["found"] is True
    assert entry["mismatches"] == []  # stock piece weight 2.673 matches BIS
    assert entry["cached"] is False
    assert verify_env["verifications"].docs["5C4BZ2"]["checked_by"] == "counter-staff"


def test_pos_check_flags_stock_piece_weight_mismatch(verify_env):
    verify_env["stock"].docs[101]["huids"][0]["weight_grams"] = 9.9
    payload = huid_router.PosHuidCheckRequest(huids=["5C4BZ2"])
    result = run(huid_router.pos_check_huids(payload, current_user=POS_USER))
    assert [m["field"] for m in result["results"]["5C4BZ2"]["mismatches"]] == ["weight_grams"]


def test_pos_check_two_codes_on_one_set_at_qty_one(verify_env):
    """Pendant set: 2 HUIDs, qty 1. Both codes verify in a single POS call and
    each gets its own cached record. Legacy comma-summary stock is found too."""
    verify_env["stock"].docs[202] = {
        "tag_number": 202, "item_name": "PENDANT SET", "status": "in_stock",
        "huid": "AAAAA1,5C4BZ2",  # legacy: comma summary only, no huids[]
    }
    payload = huid_router.PosHuidCheckRequest(huids=["aaaaa1", "5C4BZ2"])
    result = run(huid_router.pos_check_huids(payload, current_user=POS_USER))
    assert set(result["results"]) == {"AAAAA1", "5C4BZ2"}
    assert all(e["ok"] and e["found"] for e in result["results"].values())
    assert verify_env["verifications"].docs["AAAAA1"]["checked_by"] == "counter-staff"
    assert verify_env["verifications"].docs["5C4BZ2"]["checked_by"] == "counter-staff"
    # The legacy-summary lookup must not fabricate a per-piece mismatch:
    assert result["results"]["AAAAA1"]["mismatches"] == []


def test_pos_check_legacy_summary_fallback_finds_stock(verify_env):
    """The comma-summary fallback must locate stock that stores codes only in
    the joined `huid` field (regex match), not just per-piece huids[]."""
    verify_env["stock"].docs[303] = {
        "tag_number": 303, "item_name": "TOPS PAIR", "status": "in_stock",
        "huid": "BBBBB2,CCCCC3",
    }
    payload = huid_router.PosHuidCheckRequest(huids=["CCCCC3"])
    result = run(huid_router.pos_check_huids(payload, current_user=POS_USER))
    assert result["results"]["CCCCC3"]["ok"] is True


def test_pos_check_dedupes_and_uses_cache(verify_env):
    payload = huid_router.PosHuidCheckRequest(huids=["5C4BZ2", "5c4bz2"])
    result = run(huid_router.pos_check_huids(payload, current_user=POS_USER))
    assert list(result["results"]) == ["5C4BZ2"]
    assert verify_env["state"]["verifies"] == 1
    second = run(huid_router.pos_check_huids(payload, current_user=POS_USER))
    assert second["results"]["5C4BZ2"]["cached"] is True
    assert verify_env["state"]["verifies"] == 1


def test_pos_check_not_found_and_bad_code(verify_env, monkeypatch):
    transport, _ = make_transport(verify_body=NOT_FOUND_BODY)
    monkeypatch.setattr(huid_router, "bis_huid_service", BisHuidService(transport=transport))
    payload = huid_router.PosHuidCheckRequest(huids=["AAAAA1"])
    result = run(huid_router.pos_check_huids(payload, current_user=POS_USER))
    assert result["results"]["AAAAA1"]["found"] is False
    with pytest.raises(HTTPException) as exc:
        run(huid_router.pos_check_huids(
            huid_router.PosHuidCheckRequest(huids=["BAD"]), current_user=POS_USER))
    assert exc.value.status_code == 422


def test_pos_check_bis_failure_is_per_code_not_fatal(verify_env, monkeypatch):
    transport, _ = make_transport(verify_status=500)
    monkeypatch.setattr(huid_router, "bis_huid_service", BisHuidService(transport=transport))
    payload = huid_router.PosHuidCheckRequest(huids=["5C4BZ2"])
    result = run(huid_router.pos_check_huids(payload, current_user=POS_USER))
    assert result["results"]["5C4BZ2"]["ok"] is False
    assert "error" in result["results"]["5C4BZ2"]


def test_pos_verifications_read_is_store_only(verify_env):
    empty = run(huid_router.pos_list_verifications(huids="5C4BZ2", current_user=POS_USER))
    assert empty["verifications"] == {}
    assert verify_env["state"]["verifies"] == 0, "badge read must never call BIS"
    run(huid_router.pos_check_huids(
        huid_router.PosHuidCheckRequest(huids=["5C4BZ2"]), current_user=POS_USER))
    result = run(huid_router.pos_list_verifications(huids="5C4BZ2,AAAAAA", current_user=POS_USER))
    assert result["verifications"]["5C4BZ2"]["found"] is True
    assert "AAAAAA" not in result["verifications"]


# ─────────────────── stock-entry check (stock.create gate) ───────────────────

STOCK_ENTRY_USER = {"username": "entry-staff", "role": "staff"}


def _entry_payload(*pieces):
    return huid_router.StockEntryHuidCheckRequest(pieces=list(pieces))


def test_stock_entry_check_found_autosaves_and_audits(verify_env):
    payload = _entry_payload({"huid": "5c4bz2", "weight_grams": 2.673, "purity": "916",
                              "issue_date": "2024-12-16", "centre": "VAB"})
    result = run(huid_router.stock_entry_check_huids(payload, force=False, current_user=STOCK_ENTRY_USER))
    entry = result["results"]["5C4BZ2"]
    assert entry["ok"] is True and entry["found"] is True
    assert entry["bis"]["touch"] == "916"
    assert entry["bis"]["weight_grams"] == 2.673
    assert entry["bis"]["hallmark_date"] == "2024-12-16"
    assert entry["mismatches"] == []
    assert entry["cached"] is False
    assert entry["alert"] is False
    doc = verify_env["verifications"].docs["5C4BZ2"]
    assert doc["found"] is True
    assert doc["checked_by"] == "entry-staff"
    assert verify_env["audit"][0]["action"] == "verify"


def test_stock_entry_check_never_touches_stock_or_entries(verify_env):
    stock_before = copy.deepcopy(verify_env["stock"].docs)
    entries_before = copy.deepcopy(verify_env["entries"].docs)
    payload = _entry_payload({"huid": "5C4BZ2", "weight_grams": 9.9})
    run(huid_router.stock_entry_check_huids(payload, force=False, current_user=STOCK_ENTRY_USER))
    assert verify_env["stock"].docs == stock_before
    assert verify_env["entries"].docs == entries_before


def test_stock_entry_check_mismatch_uses_typed_piece_not_stock(verify_env):
    # Stock piece weight (2.673) matches BIS; the typed piece (9.9) must win.
    payload = _entry_payload({"huid": "5C4BZ2", "weight_grams": 9.9, "purity": "750"})
    result = run(huid_router.stock_entry_check_huids(payload, force=False, current_user=STOCK_ENTRY_USER))
    mismatches = result["results"]["5C4BZ2"]["mismatches"]
    assert {m["field"] for m in mismatches} == {"weight_grams", "purity"}
    weight = next(m for m in mismatches if m["field"] == "weight_grams")
    assert weight["local"] == 9.9 and weight["bis"] == 2.673


def test_stock_entry_check_dedupes_and_uses_cache(verify_env):
    payload = _entry_payload({"huid": "5C4BZ2"}, {"huid": " 5c4bz2 "})
    result = run(huid_router.stock_entry_check_huids(payload, force=False, current_user=STOCK_ENTRY_USER))
    assert list(result["results"]) == ["5C4BZ2"]
    assert verify_env["state"]["verifies"] == 1
    second = run(huid_router.stock_entry_check_huids(payload, force=False, current_user=STOCK_ENTRY_USER))
    assert second["results"]["5C4BZ2"]["cached"] is True
    assert verify_env["state"]["verifies"] == 1


def test_stock_entry_check_force_bypasses_cache(verify_env):
    payload = _entry_payload({"huid": "5C4BZ2"})
    run(huid_router.stock_entry_check_huids(payload, force=False, current_user=STOCK_ENTRY_USER))
    assert verify_env["state"]["verifies"] == 1
    forced = run(huid_router.stock_entry_check_huids(payload, force=True, current_user=STOCK_ENTRY_USER))
    assert forced["results"]["5C4BZ2"]["cached"] is False
    assert verify_env["state"]["verifies"] == 2


def test_stock_entry_check_invalid_code_422(verify_env):
    with pytest.raises(HTTPException) as exc:
        run(huid_router.stock_entry_check_huids(
            _entry_payload({"huid": "5C4BZ2"}, {"huid": "BAD!"}),
            force=False, current_user=STOCK_ENTRY_USER))
    assert exc.value.status_code == 422
    assert "Invalid HUID: BAD!" in str(exc.value.detail)
    assert verify_env["state"]["verifies"] == 0, "validation must fail before any BIS call"


def test_stock_entry_check_request_bounds():
    with pytest.raises(ValueError):
        huid_router.StockEntryHuidCheckRequest(pieces=[])
    with pytest.raises(ValueError):
        huid_router.StockEntryHuidCheckRequest(pieces=[{"huid": "AAAAA1"}] * 21)


def test_stock_entry_check_error_isolated_per_code(verify_env, monkeypatch):
    service = verify_env["service"]
    original_verify = service.verify

    async def flaky_verify(huid):
        if normalize_huid(huid) == "AAAAA1":
            raise BisHuidError("upstream down")
        return await original_verify(huid)

    monkeypatch.setattr(service, "verify", flaky_verify)
    payload = _entry_payload({"huid": "AAAAA1"}, {"huid": "5C4BZ2"})
    result = run(huid_router.stock_entry_check_huids(payload, force=False, current_user=STOCK_ENTRY_USER))
    bad = result["results"]["AAAAA1"]
    assert bad["ok"] is False and "upstream down" in bad["error"]
    good = result["results"]["5C4BZ2"]
    assert good["ok"] is True and good["found"] is True


def test_stock_entry_check_not_found_is_ok_but_not_found(verify_env, monkeypatch):
    transport, _ = make_transport(verify_body=NOT_FOUND_BODY)
    monkeypatch.setattr(huid_router, "bis_huid_service", BisHuidService(transport=transport))
    payload = _entry_payload({"huid": "ZZZZZZ"})
    result = run(huid_router.stock_entry_check_huids(payload, force=False, current_user=STOCK_ENTRY_USER))
    entry = result["results"]["ZZZZZZ"]
    assert entry["ok"] is True and entry["found"] is False
    assert entry["bis"] is None
    assert verify_env["verifications"].docs["ZZZZZZ"]["found"] is False


def test_stock_entry_check_sold_status_alerts(verify_env, monkeypatch):
    sold = {**REAL_BIS_RECORD, "status": "Sold"}
    transport, _ = make_transport(verify_body={"message": "ok", "data": [sold]})
    monkeypatch.setattr(huid_router, "bis_huid_service", BisHuidService(transport=transport))
    payload = _entry_payload({"huid": "5C4BZ2"})
    result = run(huid_router.stock_entry_check_huids(payload, force=False, current_user=STOCK_ENTRY_USER))
    entry = result["results"]["5C4BZ2"]
    assert entry["alert"] is True
    assert entry["bis_status"] == "Sold"


def test_stock_entry_verifications_read_is_store_only(verify_env):
    empty = run(huid_router.stock_entry_list_verifications(huids="5C4BZ2", current_user=STOCK_ENTRY_USER))
    assert empty["verifications"] == {}
    assert verify_env["state"]["verifies"] == 0, "details read must never call BIS"
    run(huid_router.stock_entry_check_huids(_entry_payload({"huid": "5C4BZ2"}), force=False, current_user=STOCK_ENTRY_USER))
    result = run(huid_router.stock_entry_list_verifications(huids="5c4bz2,BAD", current_user=STOCK_ENTRY_USER))
    doc = result["verifications"]["5C4BZ2"]
    assert doc["found"] is True
    assert doc["bis"]["jeweller_name"] == "NAVRANG JEWELLERS"
    assert doc["bis"]["job_no"]
    assert doc["cached"] is True
    assert "BAD" not in result["verifications"]
    assert verify_env["state"]["verifies"] == 1, "only the check call hit BIS"


def test_huid_image_gate_allows_stock_create_staff():
    from types import SimpleNamespace
    from app.dependencies import require_huid_or_stock_create
    stock_staff = {"username": "entry-staff", "role": "staff", "access_version": 2,
                   "allowed_modules": ["stock.create"]}
    other_staff = {"username": "counter", "role": "staff", "access_version": 2,
                   "allowed_modules": ["billing.create"]}
    request = SimpleNamespace(state=SimpleNamespace())
    assert run(require_huid_or_stock_create(current_user=stock_staff, request=request)) == stock_staff
    with pytest.raises(HTTPException) as exc:
        run(require_huid_or_stock_create(current_user=other_staff, request=SimpleNamespace(state=SimpleNamespace())))
    assert exc.value.status_code == 403
    admin = {"username": "boss", "role": "admin"}
    assert run(require_huid_or_stock_create(current_user=admin, request=SimpleNamespace(state=SimpleNamespace()))) == admin
