"""End-to-end acceptance test for households, caste and WhatsApp audience.

Copies `customers` and `invoices` from the production database into a scratch
database (`navratna_staging_test`), runs the real routers against it, then drops
the scratch database. Production data is never modified.

    docker exec -e SOURCE_DB=navratna_production nj-backend \
        python /app/scripts/verify_customer_families_e2e.py

Exit code 0 means every check passed. Re-run it after a deploy to prove the
live endpoints still behave.
"""
import asyncio
import os
import types

from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import MongoClient

import app.database as database
from app.models.customer import CustomerCreate
from app.routers import customers as cust
from app.routers import whatsapp_campaigns as wa
from app.services.customer_families import normalize_phone
from app.services.whatsapp_campaigns import plan_audience

STAGING = "navratna_staging_test"
sync = MongoClient(os.environ["MONGO_URL"])
src = sync[os.environ.get("SOURCE_DB", "navratna_production")]
motor = AsyncIOMotorClient(os.environ["MONGO_URL"])
client = motor
db = motor[STAGING]
database.db = db

results = []

def check(name, condition, detail=""):
    results.append((name, bool(condition), detail))
    print(("PASS " if condition else "FAIL ") + name + (" :: " + str(detail) if detail else ""))
    if not condition:
        print("\nFAILED at:", name)
        raise SystemExit(1)


async def seed():
    await db.customers.drop()
    await db.invoices.drop()
    await db.customer_import_staging.drop()
    await db.audit_logs.drop()
    custs = list(src.customers.find({}))
    if custs:
        await db.customers.insert_many(custs)
    invs = list(src.invoices.find({}))
    if invs:
        await db.invoices.insert_many(invs)
    return len(custs), len(invs)


async def main():
    n_cust, n_inv = await seed()
    check("staging copy seeded from production", n_cust == 1625 and n_inv == 321, f"{n_cust} customers, {n_inv} invoices")

    fam = await cust.list_families({})
    check("families endpoint returns the 19 households", len(fam["families"]) == 19, len(fam["families"]))
    check("every household has exactly 2 members", all(f["member_count"] == 2 for f in fam["families"]))
    check("unlinked count is active customers minus family members",
          fam["unlinked"] == 1618 - 38, fam["unlinked"])

    sug = await cust.family_link_suggestions({})
    reasons = {s["reason"] for s in sug["suggestions"]}
    check("suggestions endpoint works and finds candidates", len(sug["suggestions"]) > 50,
          f"{len(sug['suggestions'])} suggestions, reasons={sorted(reasons)}")

    comm = await cust.community_clusters(2, {})
    by_sur = {r["surname"]: r for r in comm["surnames"]}
    check("caste clusters include Divraniya with the right count",
          by_sur.get("divraniya", {}).get("count", 0) >= 57, by_sur.get("divraniya", {}).get("count"))
    check("clusters carry customer ids for bulk tagging",
          len(by_sur["divraniya"]["customer_ids"]) == by_sur["divraniya"]["count"])

    # ── WhatsApp audience on real imported data ──────────────────────────────
    rows = await wa._gather_customers("NJ", None, 5000)
    plan = plan_audience(rows, set(), set(), 100000)
    row_ids = {r.get("id") for r in rows}
    invoice_customer_ids = set(await db.invoices.distinct("customer_id"))
    imported_no_invoice = await db.customers.count_documents({
        "munim_user_id": {"$ne": None}, "deleted_at": None,
        "contact": {"$nin": [None, ""]}, "id": {"$nin": list(invoice_customer_ids)},
    })
    missing = [c["id"] async for c in db.customers.find({
        "munim_user_id": {"$ne": None}, "deleted_at": None,
        "contact": {"$nin": [None, ""]}, "id": {"$nin": list(invoice_customer_ids)},
    }, {"id": 1}) if c["id"] not in row_ids]
    check("imported customers with no new bill are in the audience",
          imported_no_invoice > 0 and not missing, f"{imported_no_invoice} such customers, missing={len(missing)}")
    valid_phones = {normalize_phone(r.get("contact")) for r in rows if normalize_phone(r.get("contact"))}
    check("audience holds every distinct reachable phone exactly once",
          plan["total"] == len(valid_phones), f"total={plan['total']} distinct={len(valid_phones)}")
    old_phones = {normalize_phone(c["contact"]) async for c in db.customers.find(
        {"munim_user_id": {"$ne": None}, "deleted_at": None, "contact": {"$nin": [None, ""]}},
        {"contact": 1}) if normalize_phone(c["contact"])}
    check("every old-ERP phone is reachable by a campaign",
          not (old_phones - valid_phones), f"old={len(old_phones)} missing={len(old_phones - valid_phones)}")
    check("no duplicate phone is ever queued",
          len({r["phone"] for r in plan["rows"]}) == len(plan["rows"]))

    # ── prove one message per family when members have different phones ──────
    free = await db.customers.find({
        "deleted_at": None, "family_id": None,
        "contact": {"$regex": "^[6-9][0-9]{9}$"},
    }, {"_id": 0, "id": 1, "name": 1, "contact": 1}).to_list(2)
    # different phones are required for this to mean anything
    if len(free) == 2 and free[0]["contact"] != free[1]["contact"]:
        linked = await cust.link_family({"customer_ids": [free[0]["id"], free[1]["id"]]}, {})
        check("link_family creates one household", linked["family_id"] and linked["linked"] == 2, linked)
        rows2 = await wa._gather_customers("NJ", None, 5000)
        plan2 = plan_audience(rows2, set(), set(), 100000)
        queued = {r["customer_id"] for r in plan2["rows"]} & {free[0]["id"], free[1]["id"]}
        check("only one member of the linked family is queued",
              len(queued) == 1 and plan2["skipped"]["duplicate_family"] >= 1,
              f"queued={len(queued)}, duplicate_family={plan2['skipped']['duplicate_family']}")
        fam2 = await cust.list_families({})
        check("the new household appears in the families list", len(fam2["families"]) == 20, len(fam2["families"]))
        await cust.unlink_family({"customer_ids": [free[0]["id"], free[1]["id"]]}, {})
        check("unlink restores the previous state", len((await cust.list_families({}))["families"]) == 19)
    else:
        check("two different-phone unlinked customers available for family test", False, free)

    # ── create / edit form round trip ───────────────────────────────────────
    req = types.SimpleNamespace(client=types.SimpleNamespace(host="127.0.0.1"), headers={})
    created = await cust.create_customer(req, CustomerCreate(name="Staging Test Customer", contact="9000000123"), {})
    doc = await db.customers.find_one({"id": created.id})
    check("create_customer writes a normal customer", doc and doc["contact"] == "9000000123")

    await cust.update_customer(created.id, CustomerCreate(
        name="Staging Test Customer", contact="9000000123",
        religion="Hindu", caste="Patel", family_id="stagingfam", address="Test address",
    ), {})
    doc = await db.customers.find_one({"id": created.id})
    check("edit form saves religion, caste and family_id",
          doc["religion"] == "Hindu" and doc["caste"] == "Patel" and doc["family_id"] == "stagingfam")

    imported = await db.customers.find_one({
        "munim_user_id": {"$ne": None}, "deleted_at": None, "legacy_total_spend": {"$gt": 0},
    })
    legacy_spend = imported["legacy_total_spend"]
    await cust.update_customer(imported["id"], CustomerCreate(
        name=imported["name"], contact=imported["contact"],
        religion="Hindu", caste="Patel", family_id=imported.get("family_id"),
    ), {})
    after = await db.customers.find_one({"id": imported["id"]})
    check("editing an imported customer preserves import fields",
          after.get("munim_user_id") == imported["munim_user_id"] and after.get("firm_id") == "NJ"
          and after.get("source") == "munim" and after.get("legacy_total_spend") == legacy_spend,
          {k: after.get(k) for k in ("munim_user_id", "firm_id", "source", "legacy_total_spend")})

    tagged = await cust.bulk_tag({"customer_ids": [created.id, imported["id"]], "caste": "Patel"}, {})
    check("bulk tag updates several customers", tagged["updated"] == 2, tagged)

    await motor.drop_database(STAGING)
    check("staging database removed", STAGING not in await motor.list_database_names())
    print("\nALL CHECKS PASSED (%d)" % len(results))


if __name__ == "__main__":
    asyncio.run(main())
