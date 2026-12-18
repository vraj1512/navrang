"""
Jewellery Entries API Routes
Jewellery entry management with supplier validation
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Body
from app.utils.datetime_utils import get_ist_now_isoformat
from typing import List, Union
from pydantic import BaseModel, Field
import logging
from app.utils.image_utils import extract_r2_key_from_url  # 🚨 P0 FIX: Proper URL parsing for security

# Import dependencies from app/
from app import database
from app.config import Config
from app.models.jewellery import JewelleryEntry, JewelleryEntryCreate, JewelleryItem
from app.models.approval import PendingApproval, ApprovalResponse
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.dependencies import (
    get_current_user, require_role, require_jewellery_access, verify_firm_access,
    firm_scope_filter, firm_document_guard, cross_firm_write_note,
    firm_for_supplier_write,
)

_entry_guard = firm_document_guard(
    "jewellery_entries", "entry_id", allow_admin_cross_firm=True
)
from app.services.cache_service import invalidate_cache
from app.services.r2_service import get_r2_client
from app.routers.supplier_purge import _copy_to_gallery, _safe_r2_key, _to_r2_key
from app.utils.audit import create_audit_log
import os



router = APIRouter()

# R2 Configuration
R2_BUCKET_NAME = os.environ.get('R2_BUCKET_NAME')


def _validate_voucher_policy(entry: JewelleryEntryCreate, current_user: dict) -> None:
    """Enforce voucher requirement policy: owner (Config.OWNER_USERNAME) may skip,
    everyone else must upload at least one voucher image.
    
    This check lives in the router because it's a policy of the CALLER, not of
    the payload shape — the JewelleryEntryCreate model allows empty vouchers
    (they're stored legitimately for owner entries), but the business rule that
    non-owner users must upload is enforced here.
    """
    # Owner gets a free pass
    if current_user.get("username") == Config.OWNER_USERNAME:
        return
        
    # Everyone else must upload at least one voucher
    has_single = bool(entry.voucher_image)
    has_multi = bool(entry.voucher_images and len(entry.voucher_images) > 0)
    if not (has_single or has_multi):
        raise HTTPException(
            status_code=400,
            detail="At least one voucher image is required. Upload a voucher or contact admin."
        )


@router.post("/jewellery-entries", response_model=Union[JewelleryEntry, ApprovalResponse])
async def create_jewellery_entry(
    request: Request,
    entry: JewelleryEntryCreate,
    current_user: dict = Depends(require_jewellery_access),
    firm_id: str = Query("NJ", description="Verified firm context")
):
    # 🚨 ENFORCE VOUCHER POLICY: owner may skip, others must upload
    _validate_voucher_policy(entry, current_user)
    
    try:
        firm_id = firm_id if isinstance(firm_id, str) else "NJ"
        verified_firm_id = verify_firm_access(firm_id, request)
        # 🚨 CRITICAL FIX: Filter out None values to allow default_factory to work
        # entry_date=None was overriding the default_factory, blocking new entries
        entry_data = {k: v for k, v in entry.model_dump().items() if v is not None}
        entry_obj = JewelleryEntry(**entry_data)

        # 🚨 P0 FIX: Validate items array is not empty
        if not entry_obj.items or len(entry_obj.items) == 0:
            raise HTTPException(
                status_code=400,
                detail="Jewellery entry must have at least one item. Please add items before submitting."
            )

        # Validate all supplier_ids exist and names match
        # OPTIMIZATION: Use $in query to fetch all suppliers at once (N+1 fix)
        unique_supplier_ids = list(set(item.supplier_id for item in entry_obj.items))

        # The IE1 session is an owner-wide view, so entries for NJ suppliers get
        # created from it too. Stamp the firm whose book the gold lands in, or the
        # entry vanishes from the NJ ledger (same bug as Astmangal's settlements).
        verified_firm_id = await firm_for_supplier_write(verified_firm_id, unique_supplier_ids)

        # Fetch active suppliers
        cursor = database.db.suppliers.find({
            "id": {"$in": unique_supplier_ids},
            "deleted_at": None  # Only accept active suppliers
        }, {"id": 1, "name": 1})  # OPTIMIZATION: Projection to fetch only necessary fields
        fetched_suppliers = await cursor.to_list(length=None)

        # Create map for O(1) lookup
        unique_suppliers = {s['id']: s for s in fetched_suppliers}

        for item in entry_obj.items:
            if item.supplier_id not in unique_suppliers:
                raise HTTPException(
                    status_code=404,
                    detail=f"Supplier with ID '{item.supplier_id}' not found or has been deleted. Please select an active supplier."
                )

            # Validate supplier_name matches (prevent data inconsistency)
            if item.supplier_name != unique_suppliers[item.supplier_id]['name']:
                raise HTTPException(
                    status_code=400,
                    detail=f"Supplier name mismatch for ID '{item.supplier_id}'. Expected '{unique_suppliers[item.supplier_id]['name']}', got '{item.supplier_name}'"
                )

        # Check if user requires approval (individual setting, not role-based)
        if current_user.get("requires_approval", True) and current_user["role"] != UserRole.ADMIN.value:
            approval = PendingApproval(
                firm_id=verified_firm_id,
                type="jewellery_entry",
                data={**entry_obj.model_dump(), "firm_id": verified_firm_id},
                submitted_by=current_user["username"],
                submitted_by_name=current_user["full_name"]
            )
            await database.db.pending_approvals.insert_one(approval.model_dump())
            # Notify admins (in-app feed + push). Best-effort — never block submit.
            try:
                from app.utils.notify import notify_admins
                await notify_admins(
                    title="New approval pending",
                    body=f"Jewellery entry from {approval.submitted_by_name} needs your approval.",
                    url="/notifications", ntype="approval", tag="approval",
                )
            except Exception as e:
                logging.warning(f"jewellery approval notify failed: {e}")
            return ApprovalResponse(message="Jewellery entry submitted for admin approval", approval_id=approval.id)

        # Admin can create directly - set status to "approved" automatically
        entry_dict = entry_obj.model_dump()
        entry_dict["firm_id"] = verified_firm_id
        entry_dict["status"] = "approved"  # Admin-created entries are auto-approved
        # Set creator information for audit trail
        entry_dict["created_by"] = current_user["username"]
        entry_dict["created_by_name"] = current_user["full_name"]
        await database.db.jewellery_entries.insert_one(entry_dict)

        # Audit log (mandatory after every financial mutation). Best-effort —
        # a logging failure must never break the gold-stock entry write.
        try:
            await create_audit_log(
                action="jewellery_entry_created",
                resource_type="jewellery_entry",
                resource_id=entry_obj.id,
                user=current_user,
                details={
                    "entry_date": entry_dict.get("entry_date"),
                    "supplier_ids": list(set(item.supplier_id for item in entry_obj.items)),
                    "item_count": len(entry_obj.items),
                },
            )
        except Exception as _audit_err:
            logging.warning(f"jewellery create audit log failed: {_audit_err}")

        # Update entry_obj to return correct status
        entry_obj.status = "approved"

        # CRITICAL FIX #24: Invalidate ledger cache for affected suppliers
        supplier_ids = set(item.supplier_id for item in entry_obj.items)
        for supplier_id in supplier_ids:
            await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache("ledger:*")

        return entry_obj
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error creating jewellery entry: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to create jewellery entry. Please check the input and try again.")

@router.get("/jewellery-entries")
async def get_jewellery_entries(
    page: int = 1,
    page_size: int = 50,
    supplier_id: str = None,
    start_date: str = None,
    end_date: str = None,
    _: dict = Depends(require_jewellery_access),
    request: Request = None,
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """Get jewellery entries with pagination and optional supplier filter"""
    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request) if request else "NJ"
    query = {"$and": [firm_scope_filter(verified_firm_id), {"status": {"$ne": "deleted"}}]}
    if supplier_id:
        # FIXED: supplier_id is in items array, not at entry level
        query["items.supplier_id"] = supplier_id
    if start_date or end_date:
        entry_date = {}
        if start_date:
            entry_date["$gte"] = start_date
        if end_date:
            entry_date["$lte"] = end_date
        query["entry_date"] = entry_date

    result = await paginate_results(
        collection=database.db.jewellery_entries,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="entry_date",
        sort_order=-1
    )

    # Transform to JewelleryEntry models with error handling
    # Some old data may have validation issues (e.g., net_weight > gross_weight)
    valid_items = []
    for e in result["items"]:
        try:
            entry_dict = JewelleryEntry(**e).model_dump()
            valid_items.append(entry_dict)
        except Exception as validation_error:
            # Log validation error but don't crash
            logging.warning(f"Validation error for entry {e.get('id', 'unknown')}: {str(validation_error)}")
            # 🔒 FIX: Exclude MongoDB _id field (create copy to avoid mutating source)
            entry_copy = {k: v for k, v in e.items() if k != '_id'}
            valid_items.append(entry_copy)

    result["items"] = valid_items
    return result

@router.get("/jewellery-entries/{entry_id}", response_model=JewelleryEntry)
async def get_jewellery_entry(
    entry_id: str,
    _: dict = Depends(require_jewellery_access),
    request: Request = None,
    firm_id: str = Query("NJ", description="Verified firm context")
):
    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request) if request else "NJ"
    entry = await database.db.jewellery_entries.find_one({"$and": [firm_scope_filter(verified_firm_id), {"id": entry_id, "status": {"$ne": "deleted"}}]})
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")
    return JewelleryEntry(**entry)

@router.put("/jewellery-entries/{entry_id}", response_model=JewelleryEntry)
async def update_jewellery_entry(
    entry_id: str,
    entry: JewelleryEntryCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    request: Request = None,
    firm_id: str = Query("NJ", description="Verified firm context")
):
    # 🚨 ENFORCE VOUCHER POLICY: owner may skip, others must upload
    _validate_voucher_policy(entry, current_user)
    
    try:
        firm_id = firm_id if isinstance(firm_id, str) else "NJ"
        verified_firm_id = verify_firm_access(firm_id, request) if request else "NJ"
        result = await database.db.jewellery_entries.find_one({"$and": [firm_scope_filter(verified_firm_id), {"id": entry_id}]})
        if not result:
            raise HTTPException(status_code=404, detail="Entry not found")

        # FIX: Preserve existing entry_date if not provided in update
        entry_dict = entry.model_dump()
        if entry_dict.get('entry_date') is None:
            entry_dict['entry_date'] = result.get('entry_date')

        entry_obj = JewelleryEntry(**entry_dict)

        # Validate all supplier_ids exist and names match
        # OPTIMIZATION: Use $in query to fetch all suppliers at once (N+1 fix)
        unique_supplier_ids = list(set(item.supplier_id for item in entry_obj.items))

        # Fetch active suppliers
        cursor = database.db.suppliers.find({
            "id": {"$in": unique_supplier_ids},
            "deleted_at": None  # Only accept active suppliers
        }, {"id": 1, "name": 1})  # OPTIMIZATION: Projection to fetch only necessary fields
        fetched_suppliers = await cursor.to_list(length=None)

        # Create map for O(1) lookup
        unique_suppliers = {s['id']: s for s in fetched_suppliers}

        for item in entry_obj.items:
            if item.supplier_id not in unique_suppliers:
                raise HTTPException(
                    status_code=404,
                    detail=f"Supplier with ID '{item.supplier_id}' not found or has been deleted. Please select an active supplier."
                )

            # Validate supplier_name matches
            if item.supplier_name != unique_suppliers[item.supplier_id]['name']:
                raise HTTPException(
                    status_code=400,
                    detail=f"Supplier name mismatch for ID '{item.supplier_id}'"
                )

        update_data = entry_obj.model_dump()

        # Preserve item fields the model does not know about.
        #
        # `items` is replaced wholesale by this PUT, but JewelleryItem models
        # only a subset of what is stored on disk (item_type, box_number,
        # melting_percent and per-item notes are unmodelled and the model is
        # extra="ignore"). Without this merge, every edit silently deletes
        # those fields from every item in the entry.
        _known_item_fields = set(JewelleryItem.model_fields.keys())
        _existing_items = result.get("items") or []
        if len(update_data.get("items", [])) != len(_existing_items):
            # Items are matched by position. Neither edit dialog can add, remove
            # or reorder items today, so a mismatch means some other client is
            # rewriting the array. Merge best-effort but leave a trail, because
            # a silent misalignment would attach one item's metadata to another.
            logging.warning(
                "Jewellery entry %s: PUT sent %d items against %d stored. "
                "Preserved fields are matched by index and may be misaligned.",
                entry_id,
                len(update_data.get("items", [])),
                len(_existing_items),
            )
        _merged_items = []
        for _index, _item in enumerate(update_data.get("items", [])):
            _previous = _existing_items[_index] if _index < len(_existing_items) else {}
            _preserved = {k: v for k, v in _previous.items() if k not in _known_item_fields}
            _merged_items.append({**_preserved, **_item})
        if _merged_items:
            update_data["items"] = _merged_items

        # CRITICAL: Don't overwrite ID and created_at
        update_data.pop('id', None)
        update_data.pop('created_at', None)
        # BUGFIX: JewelleryEntryCreate has no status/creator fields, so the
        # reconstructed JewelleryEntry carries DEFAULTS (status="pending",
        # created_by=None). $set-ing those would UN-APPROVE an approved entry and
        # wipe the original creator on every admin edit. Preserve them.
        update_data.pop('status', None)
        update_data.pop('created_by', None)
        update_data.pop('created_by_name', None)
        # BUGFIX: JewelleryEntryCreate has no firm_id either, so the
        # reconstructed model carries firm_id=None and $set-ing it UN-STAMPS the
        # entry: it drops out of its firm's ledger after one edit. The book a
        # row was created in never changes on an edit, so never send the field.
        update_data.pop('firm_id', None)
        # Same class of bug for the two other fields the create model does not
        # carry: display_order is set only by the ledger reorder PATCH, and an
        # omitted voucher_images must not clear the stored pages (sending []
        # explicitly still clears them).
        update_data.pop('display_order', None)
        if update_data.get('voucher_images') is None:
            update_data.pop('voucher_images', None)
        new_updated_at = get_ist_now_isoformat()
        update_data['updated_at'] = new_updated_at

        # CRITICAL FIX #31: Optimistic locking - only update if updated_at hasn't changed
        # This prevents lost updates when two admins edit simultaneously
        old_updated_at = result.get('updated_at', result.get('created_at'))

        # CRITICAL FIX #60: Handle entries without updated_at field (created before this feature)
        # Use $or to match either: updated_at exists and matches, OR no updated_at and created_at matches
        update_result = await database.db.jewellery_entries.find_one_and_update(
            {
                "id": entry_id,
                "$or": [
                    {"updated_at": old_updated_at},  # Entry has been updated before
                    {"updated_at": {"$exists": False}, "created_at": old_updated_at}  # Never updated
                ]
            },
            {"$set": update_data},
            return_document=True
        )

        if not update_result:
            raise HTTPException(
                status_code=409,
                detail="Entry was modified by another user. Please refresh and try again."
            )

        # CRITICAL FIX #24: Invalidate cache for old AND new suppliers
        # (entry might have changed suppliers)
        old_supplier_ids = set(item["supplier_id"] for item in result.get("items", []))
        new_supplier_ids = set(item.supplier_id for item in entry_obj.items)
        all_affected_suppliers = old_supplier_ids | new_supplier_ids

        for supplier_id in all_affected_suppliers:
            await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache("ledger:*")

        # Audit log (mandatory after every financial mutation). Best-effort.
        try:
            await create_audit_log(
                action="jewellery_entry_updated",
                resource_type="jewellery_entry",
                resource_id=entry_id,
                user=current_user,
                details={
                    "entry_date": update_data.get("entry_date"),
                    "supplier_ids": list(new_supplier_ids),
                    "item_count": len(entry_obj.items),
                },
            )
        except Exception as _audit_err:
            logging.warning(f"jewellery update audit log failed: {_audit_err}")

        # Return the already-updated entry from find_one_and_update
        return JewelleryEntry(**update_result)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error updating jewellery entry {entry_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to update jewellery entry. Please try again.")

@router.post("/jewellery-entries/{entry_id}/attach-images")
async def attach_jewellery_entry_images(
    entry_id: str,
    request: Request,
    image_urls: List[str] = Body(..., description="Uploaded jewellery/voucher image URLs to append"),
    field: str = Query("voucher_images", description="Which list to append to: voucher_images or jewellery_images"),
    firm_id: str = Query("NJ", description="Verified firm context"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """
    Attach uploaded image(s) to an EXISTING jewellery entry.

    Used from the Ledger after the entry is made/approved: the admin
    photographs the physical voucher or jewellery and attaches it after the
    fact. Appends to the per-item jewellery_images[] lists or the entry's
    voucher_images[] list. Hard cap: 10 voucher images, 10 per item
    (matches JewelleryEntryCreate limits).
    """
    if field not in ("voucher_images", "jewellery_images"):
        raise HTTPException(status_code=400, detail="field must be 'voucher_images' or 'jewellery_images'")
    if not isinstance(image_urls, list) or not image_urls:
        raise HTTPException(status_code=400, detail="image_urls must be a non-empty list")

    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request) if request else "NJ"
    entry = await database.db.jewellery_entries.find_one(
        {"$and": [firm_scope_filter(verified_firm_id), {"id": entry_id, "status": {"$ne": "deleted"}}]}
    )
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")

    cleaned = []
    for u in image_urls:
        if not isinstance(u, str) or not u.strip():
            raise HTTPException(status_code=400, detail="image_urls must contain URL strings")
        cleaned.append(u.strip())

    MAX_IMAGES = 10
    now_iso = get_ist_now_isoformat()
    supplier_ids = list({i.get("supplier_id") for i in entry.get("items", []) if i.get("supplier_id")})

    if field == "voucher_images":
        existing = entry.get("voucher_images") or []
        if entry.get("voucher_image") and entry.get("voucher_image") not in existing:
            existing = existing + [entry["voucher_image"]]
        if len(existing) + len(cleaned) > MAX_IMAGES:
            raise HTTPException(status_code=400, detail=f"Maximum {MAX_IMAGES} voucher images per entry (currently {len(existing)})")
        new_list = existing + cleaned
        update_fields = {
            "voucher_images": new_list,
            "voucher_image": entry.get("voucher_image") or new_list[0],
            "last_modified": now_iso,
            "modified_by": current_user.get("username"),
        }
        await database.db.jewellery_entries.update_one({"id": entry_id}, {"$set": update_fields})
    else:
        # Per-item jewellery images: attach to EVERY item in the entry
        # (entries are per-supplier batches; item-level targeting comes later
        # if ever needed). Existing images are preserved per item.
        items = entry.get("items", [])
        updated_items = []
        for item in items:
            imgs = list(item.get("jewellery_images") or [])
            if item.get("jewellery_image") and item.get("jewellery_image") not in imgs:
                imgs.append(item["jewellery_image"])
            if len(imgs) + len(cleaned) > MAX_IMAGES:
                raise HTTPException(status_code=400, detail=f"Maximum {MAX_IMAGES} jewellery images per item (currently {len(imgs)})")
            new_imgs = imgs + cleaned
            updated = dict(item)
            updated["jewellery_images"] = new_imgs
            if not updated.get("jewellery_image"):
                updated["jewellery_image"] = new_imgs[0]
            updated_items.append(updated)
        await database.db.jewellery_entries.update_one(
            {"id": entry_id},
            {"$set": {"items": updated_items, "last_modified": now_iso, "modified_by": current_user.get("username")}}
        )

    try:
        await create_audit_log(
            action="jewellery_entry_images_attached",
            resource_type="jewellery_entry",
            resource_id=entry_id,
            user=current_user,
            details={"field": field, "attached": cleaned, "count": len(cleaned)},
            ip_address=request.client.host if request.client else "unknown",
        )
    except Exception as audit_error:
        logging.warning("Jewellery image-attach audit failed for %s: %s", entry_id, audit_error)

    for supplier_id in supplier_ids:
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
    await invalidate_cache("ledger:*")

    target = "voucher image(s)" if field == "voucher_images" else "jewellery image(s)"
    return {"message": f"Attached {len(cleaned)} {target}", "entry_id": entry_id}


def _entry_jewellery_images(entry: dict) -> list:
    """(supplier_id, image_url) for every item photo, deduped."""
    pairs = []
    for item in entry.get("items") or []:
        supplier_id = str(item.get("supplier_id") or "")
        if not supplier_id:
            continue
        urls = list(item.get("jewellery_images") or [])
        if item.get("jewellery_image"):
            urls.append(item["jewellery_image"])
        for url in urls:
            if url and (supplier_id, url) not in pairs:
                pairs.append((supplier_id, url))
    return pairs


@router.delete("/jewellery-entries/{entry_id}")
async def delete_jewellery_entry(
    entry_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    request: Request = None,
    firm_id: str = Query("NJ", description="Verified firm context"),
    _: None = Depends(_entry_guard)
):
    """Soft-delete jewellery entry and its associated images from R2"""
    # Get entry first (needed for audit log details and image cleanup)
    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request) if request else "NJ"
    entry = await database.db.jewellery_entries.find_one({"$and": [firm_scope_filter(verified_firm_id), {"id": entry_id, "status": {"$ne": "deleted"}}]})
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")

    # Keep the item photos: copy them into the supplier gallery before the
    # entry leaves the ledger. Voucher images are still deleted below.
    jewellery_pairs = _entry_jewellery_images(entry)
    jewellery_images_saved = 0
    client = None
    if jewellery_pairs or entry.get('voucher_images') or entry.get('voucher_image'):
        try:
            client = get_r2_client()
        except Exception as exc:
            if jewellery_pairs:
                raise HTTPException(
                    status_code=503,
                    detail="Could not reach image storage to save the jewellery photos. Nothing was deleted; try again.",
                )
            logging.warning("Could not reach image storage for entry %s: %s", entry_id, exc)

    if jewellery_pairs and client is not None:
        for supplier_id, url in jewellery_pairs:
            result = await _copy_to_gallery(client, supplier_id, url)
            if result.get("ok"):
                jewellery_images_saved += 1
            else:
                raise HTTPException(
                    status_code=503,
                    detail=(
                        f"Could not save a jewellery photo to the supplier gallery: {result.get('reason')}. "
                        "Nothing was deleted; try again."
                    ),
                )

    # Soft-delete: mark as deleted instead of removing the record (financial records must never be hard-deleted)
    soft_delete_result = await database.db.jewellery_entries.update_one(
        {"$and": [firm_scope_filter(verified_firm_id), {"id": entry_id}]},
        {"$set": {
            "status": "deleted",
            "deleted_at": get_ist_now_isoformat(),
            "deleted_by": current_user.get("username"),
        }}
    )
    if soft_delete_result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Entry not found")

    # Delete voucher images from R2 (best effort - don't fail if image deletion fails)
    images_deleted = 0
    if client is not None:
        try:
            # Support both single and multi-voucher formats.
            voucher_images = list(entry.get('voucher_images') or [])
            if entry.get('voucher_image'):
                voucher_images.append(entry['voucher_image'])

            for url in dict.fromkeys(voucher_images):
                try:
                    key = _to_r2_key(url)
                    if _safe_r2_key(key):
                        client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                        images_deleted += 1
                        logging.info(f"Deleted voucher image: {key}")
                    else:
                        logging.warning(f"Invalid or suspicious file key in URL: {url}")
                except Exception as img_error:
                    logging.warning(f"Failed to delete voucher image from R2: {img_error}")

            logging.info(f"Deleted entry {entry_id} and {images_deleted} voucher images from R2")

        except Exception as e:
            logging.error(f"Error deleting voucher images for entry {entry_id}: {e}")
            # Continue - entry is already deleted from DB

    # CRITICAL FIX #24: Invalidate ledger cache for affected suppliers
    supplier_ids = set(item.get("supplier_id") for item in entry.get("items", []) if item.get("supplier_id"))
    for supplier_id in supplier_ids:
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
    await invalidate_cache("ledger:*")

    # Audit log (mandatory after every financial mutation)
    await create_audit_log(
        action="jewellery_entry_deleted",
        resource_type="jewellery_entry",
        resource_id=entry_id,
        user=current_user,
        details={
            "entry_date": entry.get("entry_date"),
            "supplier_id": entry.get("items", [{}])[0].get("supplier_id") if entry.get("items") else None,
            "images_deleted": images_deleted,
            "jewellery_images_saved": jewellery_images_saved,
            **cross_firm_write_note(request),
        }
    )

    return {
        "message": "Entry deleted successfully",
        "images_deleted": images_deleted,
        "jewellery_images_saved": jewellery_images_saved,
    }


# ─────────────────────────────────────────────────────────────────────────────
# Date correction
# ─────────────────────────────────────────────────────────────────────────────
#
# A mistyped entry date must NOT go through PUT /jewellery-entries/{id}.
# That endpoint rebuilds the whole items array from JewelleryEntryCreate, and
# JewelleryItem models only a subset of the fields stored on disk
# (item_type, box_number, melting_percent and per-item notes are not modelled,
# and the model is `extra="ignore"`). A full PUT therefore drops those fields.
#
# This endpoint touches entry_date and nothing else.

class EntryDateUpdate(BaseModel):
    date: str = Field(..., min_length=8, max_length=40,
                      description="Correct date, YYYY-MM-DD")


@router.patch("/jewellery-entries/{entry_id}/date")
async def update_entry_date(
    entry_id: str,
    payload: EntryDateUpdate,
    request: Request,
    firm_id: str = Query("NJ", description="Verified firm context"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    _: None = Depends(_entry_guard),
):
    """Correct a jewellery entry date without rewriting its items."""
    from datetime import date as _date, datetime as _datetime, timezone as _tz, timedelta as _td

    entry = await database.db.jewellery_entries.find_one({"id": entry_id})
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")

    old_date = entry.get("entry_date")

    ist = _tz(_td(hours=5, minutes=30))
    try:
        target_day = _date.fromisoformat(str(payload.date).strip()[:10])
    except ValueError:
        raise HTTPException(status_code=400, detail="date must be YYYY-MM-DD")

    if target_day > _datetime.now(ist).date():
        raise HTTPException(status_code=400, detail="Entry date cannot be in the future")

    # Keep the original clock time when there is one, so stored values stay
    # full ISO timestamps and lexicographic sorting keeps working.
    keep_time = None
    if old_date:
        try:
            keep_time = _datetime.fromisoformat(str(old_date).replace("Z", "+00:00")).timetz()
        except ValueError:
            keep_time = None

    if str(payload.date).strip()[:10] == str(old_date or "")[:10]:
        return {"id": entry_id, "entry_date": old_date, "changed": False}

    if keep_time is not None:
        new_value = _datetime.combine(target_day, keep_time).isoformat()
    else:
        new_value = str(payload.date).strip()[:10]

    previous_updated_at = entry.get("updated_at", entry.get("created_at"))
    result = await database.db.jewellery_entries.find_one_and_update(
        {
            "id": entry_id,
            "$or": [
                {"updated_at": previous_updated_at},
                {"updated_at": {"$exists": False}, "created_at": previous_updated_at},
            ],
        },
        {"$set": {"entry_date": new_value, "updated_at": get_ist_now_isoformat()}},
        return_document=True,
    )
    if not result:
        raise HTTPException(
            status_code=409,
            detail="Entry changed while you were editing. Refresh and try again.",
        )

    supplier_ids = {
        item.get("supplier_id")
        for item in (entry.get("items") or [])
        if item.get("supplier_id")
    }
    for supplier_id in supplier_ids:
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
    await invalidate_cache("ledger:*")
    await invalidate_cache("dashboard:*")

    await create_audit_log(
        action="jewellery_entry_date_corrected",
        resource_type="jewellery_entry",
        resource_id=entry_id,
        user=current_user,
        details={
            "old_date": old_date,
            "new_date": new_value,
            "supplier_ids": sorted(supplier_ids),
            "corrected_by": current_user.get("username"),
        },
        ip_address=request.client.host if request and request.client else None,
        firm_id=firm_id if isinstance(firm_id, str) else "NJ",
    )

    return {
        "id": entry_id,
        "entry_date": new_value,
        "previous_date": old_date,
        "changed": True,
    }
