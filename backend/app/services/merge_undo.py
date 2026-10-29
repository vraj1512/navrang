"""Merge history and undo for customer merges.

A customer merge moves every reference row (invoices, orders, advances, ...)
from the duplicate ids to the keeper and tombstones the duplicate document.
That is very hard to reverse by hand afterwards: the moved rows now sit among
the keeper's own history and nothing says which rows came from where.

This module records a merge as it happens -- the duplicate snapshots plus the
exact document ids that were moved, per collection -- so a later undo can put
those rows back and restore the duplicate documents. Only merges performed
after this module exists have a record; earlier merges were not recorded and
cannot be undone through here.

Deliberately NOT reversed: the keeper document already absorbed the duplicate's
profile fields during the merge. Undo restores the duplicate as a separate
person and moves the recorded references back, which is the safe, conservative
repair. Anything typed only into the keeper after the merge is left alone.

Moved ids are recorded per duplicate (``duplicates[i].moved``) so undo can send
each row back to the record it originally belonged to. The top-level ``moved``
map is the union, kept for compact listing/counting.
"""

import logging
import uuid
from typing import Any, Dict, List, Optional

from app import database
from app.services.customer_directory import FILL_FIELDS
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat

COLLECTION = "customer_merge_undo"

# Every field a merge can change on the keeper. Undo puts these back, so the
# keeper does not keep the duplicate's legacy totals (double counting) or a
# family link it only inherited from the duplicate.
KEEPER_FIELDS = tuple(FILL_FIELDS) + (
    "legacy_invoice_count", "legacy_total_spend", "legacy_last_invoice_date",
    "tags", "contact", "munim_user_id", "merged_count",
)


class MergeNotFound(Exception):
    """No undo record with that id."""


class MergeAlreadyUndone(Exception):
    """The merge has already been reversed; refusing to do it twice."""


class MergeUndoConflict(Exception):
    """A record in the merge no longer exists, so undo cannot be complete."""


def _collection(name: str):
    db = database.db
    if db is None:
        raise RuntimeError("Database is not connected")
    return db[name]


def _user_fields(user: Optional[dict]) -> Dict[str, Any]:
    return {
        "id": (user or {}).get("id"),
        "username": (user or {}).get("username") or "system",
    }


def _moved_counts(moved: Dict[str, List[str]]) -> Dict[str, int]:
    return {name: len(ids) for name, ids in (moved or {}).items() if ids}


async def record_merge(
    keeper: dict,
    duplicates: List[dict],
    moved_ids: Dict[str, Dict[str, List[str]]],
    user: Optional[dict] = None,
    moved_phones: Optional[Dict[str, Dict[str, Dict[str, Any]]]] = None,
    keeper_after: Optional[dict] = None,
) -> dict:
    """Persist an undo record for a merge that just committed.

    Args:
        keeper: the surviving customer document.
        duplicates: the duplicate documents as they looked before the merge.
        moved_ids: ``{duplicate_id: {collection: [document ids]}}`` -- exactly
            the rows that were repointed at the keeper.
        user: the user who performed the merge.
    """
    moved_ids = moved_ids or {}
    duplicate_entries = []
    union: Dict[str, List[str]] = {}
    for doc in duplicates:
        dup_id = str(doc.get("id"))
        per_collection = {
            name: list(ids) for name, ids in (moved_ids.get(dup_id) or {}).items() if ids
        }
        for name, ids in per_collection.items():
            union.setdefault(name, []).extend(ids)
        snapshot = dict(doc)
        duplicate_entries.append({
            "id": dup_id,
            "name": doc.get("name"),
            "snapshot": snapshot,
            "moved": per_collection,
            "moved_counts": _moved_counts(per_collection),
            "phone_snapshot": (moved_phones or {}).get(dup_id) or {},
        })

    actor = _user_fields(user)
    after_source = keeper_after if keeper_after is not None else keeper
    keeper_snapshot = {field: keeper.get(field) for field in KEEPER_FIELDS}
    keeper_after_snapshot = {field: after_source.get(field) for field in KEEPER_FIELDS}
    record = {
        "id": str(uuid.uuid4()),
        "keeper_id": str(keeper.get("id")),
        "keeper_name": keeper.get("name"),
        "keeper_merged_count": keeper.get("merged_count"),
        "keeper_snapshot": keeper_snapshot,
        "keeper_after": keeper_after_snapshot,
        "duplicates": duplicate_entries,
        "moved": union,
        "moved_counts": _moved_counts(union),
        "created_at": get_ist_now_isoformat(),
        "created_by": actor["id"],
        "created_by_username": actor["username"],
        "undone_at": None,
        "undone_by": None,
        "undone_by_username": None,
    }
    await _collection(COLLECTION).insert_one(record)
    return record


async def list_merges(limit: int = 50) -> List[dict]:
    """Recent merges, newest first, with moved counts for the history view."""
    limit = max(1, min(int(limit or 50), 200))
    cursor = (
        _collection(COLLECTION)
        .find({}, {
            "_id": 0,
            "duplicates.snapshot": 0,
            "duplicates.phone_snapshot": 0,
            "keeper_snapshot": 0,
            "keeper_after": 0,
            "moved": 0,
        })
        .sort("created_at", -1)
        .limit(limit)
    )
    rows = [doc async for doc in cursor]
    for row in rows:
        counts = row.get("moved_counts") or {}
        row["moved_total"] = sum(counts.values())
        row["undone"] = bool(row.get("undone_at"))
        row.setdefault("duplicates", [])
    return rows


async def undo_merge(merge_id: str, user: Optional[dict] = None) -> dict:
    """Reverse a recorded merge: restore duplicates, move recorded rows back.

    Raises MergeNotFound for an unknown id and MergeAlreadyUndone when the
    record has already been reversed.
    """
    collection = _collection(COLLECTION)
    record = await collection.find_one({"id": str(merge_id)})
    if not record:
        raise MergeNotFound(merge_id)
    if record.get("undone_at"):
        raise MergeAlreadyUndone(merge_id)

    keeper_id = str(record.get("keeper_id") or "")
    restored: List[str] = []
    moved_back: Dict[str, int] = {}

    # Refuse before writing anything if a merged-away record was hard-deleted
    # after the merge. Otherwise the invoices would move to a customer that no
    # longer exists and the undo would still report success.
    missing = []
    for entry in record.get("duplicates") or []:
        dup_id = str(entry.get("id") or "")
        if dup_id and not await _collection("customers").find_one({"id": dup_id}):
            missing.append(dup_id)
    if missing:
        raise MergeUndoConflict(", ".join(missing))

    for entry in record.get("duplicates") or []:
        dup_id = str(entry.get("id") or "")
        if not dup_id:
            continue

        snapshot = dict(entry.get("snapshot") or {})
        snapshot.pop("_id", None)
        # These two are managed by the $unset below; leaving them in $set would
        # be a conflicting update. The snapshot predates the merge anyway.
        snapshot.pop("deleted_at", None)
        snapshot.pop("merged_into", None)
        snapshot.setdefault("id", dup_id)
        snapshot.setdefault("updated_at", get_ist_now_isoformat())

        update: Dict[str, Any] = {"$unset": {"deleted_at": "", "merged_into": ""}}
        # A merge writes "Merged into ..." into source_note. If the duplicate had
        # no note before, put it back to absent instead of leaving a lie behind.
        if "source_note" not in snapshot:
            update["$unset"]["source_note"] = ""
        if snapshot:
            update["$set"] = snapshot
        await _collection("customers").update_one({"id": dup_id}, update)

        for name, ids in (entry.get("moved") or {}).items():
            ids = [str(doc_id) for doc_id in (ids or []) if doc_id]
            if not ids:
                continue
            # Only rows still on the keeper move; if someone already reassigned
            # a row after the merge, undo must not steal it from the new owner.
            result = await _collection(name).update_many(
                {"id": {"$in": ids}, "customer_id": keeper_id},
                {"$set": {"customer_id": dup_id}},
            )
            count = getattr(result, "modified_count", 0) or 0
            if count:
                moved_back[name] = moved_back.get(name, 0) + count

        # A merge rewrites invoice phone snapshots to the keeper's number. Put
        # the exact pre-merge values back after the rows return to the duplicate.
        for doc_id, fields in (entry.get("phone_snapshot") or {}).items():
            await _collection("invoices").update_one(
                {"id": doc_id, "customer_id": dup_id}, {"$set": fields}
            )

        restored.append(dup_id)

    # Put back every keeper field the merge filled, so legacy totals are not
    # counted on both records and an inherited family link is not left behind.
    # If someone edited a field after the merge, keep their edit and report it.
    keeper_snapshot = record.get("keeper_snapshot") or {}
    keeper_after = record.get("keeper_after") or {}
    kept_keeper_fields: List[str] = []
    if keeper_snapshot:
        keeper_doc = await _collection("customers").find_one({"id": keeper_id}) or {}
        set_fields: Dict[str, Any] = {}
        unset_fields: List[str] = []
        for field, before in keeper_snapshot.items():
            if keeper_doc.get(field) != keeper_after.get(field):
                kept_keeper_fields.append(field)
                continue
            if before is None:
                unset_fields.append(field)
            else:
                set_fields[field] = before
        keeper_update: Dict[str, Any] = {}
        if set_fields:
            keeper_update["$set"] = set_fields
        if unset_fields:
            keeper_update["$unset"] = {field: "" for field in unset_fields}
        if keeper_update:
            await _collection("customers").update_one({"id": keeper_id}, keeper_update)
    else:
        # Older records only stored the count.
        before_count = record.get("keeper_merged_count")
        if before_count is None:
            await _collection("customers").update_one(
                {"id": keeper_id}, {"$unset": {"merged_count": ""}}
            )
        else:
            await _collection("customers").update_one(
                {"id": keeper_id}, {"$set": {"merged_count": before_count}}
            )

    actor = _user_fields(user)
    undone_at = get_ist_now_isoformat()
    await collection.update_one(
        {"id": str(merge_id)},
        {"$set": {
            "undone_at": undone_at,
            "undone_by": actor["id"],
            "undone_by_username": actor["username"],
        }},
    )

    try:
        await create_audit_log(
            action="merge_undo",
            resource_type="customer",
            resource_id=keeper_id,
            user=user,
            details={
                "merge_id": str(merge_id),
                "keeper": record.get("keeper_name"),
                "restored": restored,
                "moved_back": moved_back,
            },
        )
    except Exception:  # audit is best-effort for a non-financial repair
        logging.exception("Failed to audit merge undo %s", merge_id)

    return {
        "id": str(merge_id),
        "keeper_id": keeper_id,
        "keeper_name": record.get("keeper_name"),
        "restored": restored,
        "moved_back": moved_back,
        "keeper_fields_kept": kept_keeper_fields,
        "undone_at": undone_at,
    }