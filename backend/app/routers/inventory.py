"""
Inventory Router - Phase 17

Manage gold stock and link to orders:
- Track gold by purity
- Record purchases and allocations
- Real-time balance queries
- Order integration (auto-allocate on order creation)

Endpoints:
- GET  /api/inventory/balance - Current stock balance
- GET  /api/inventory/transactions - Transaction history
- POST /api/inventory/transactions - Create transaction
- POST /api/inventory/allocate-order - Allocate gold to order
- POST /api/inventory/release-order - Release allocation (cancel)
- POST /api/inventory/sync-rates - Update values from current gold rates
"""

import math
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends
from pymongo import ReturnDocument
from app import database
from app.dependencies import (
    require_role,
    require_inventory_read,
    require_inventory_write,
)
from app.utils.security import sanitize_mongodb_input
from app.models.user import UserRole
from app.models.inventory import (
    GoldInventoryBalance,
    InventoryTransaction,
    CreateInventoryTransactionRequest,
    TransactionType
)
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.audit import create_audit_log
from app.utils.doc_utils import sanitize_doc
import logging
# SECURITY FIX: per-router rate limiter to prevent brute-force / scraping
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

limiter = Limiter(key_func=_safe_remote_address)


router = APIRouter(tags=["Inventory"])


POSITIVE_TRANSACTION_TYPES = {
    TransactionType.PURCHASE,
    TransactionType.ORDER_RETURN,
}
NEGATIVE_TRANSACTION_TYPES = {
    TransactionType.ORDER_ALLOCATION,
    TransactionType.WASTAGE,
    TransactionType.SALE,
}


def validate_transaction_quantity_sign(
    transaction_type: TransactionType,
    quantity_grams: float,
) -> None:
    """Keep the signed movement consistent with its ledger meaning."""
    if transaction_type in POSITIVE_TRANSACTION_TYPES and quantity_grams <= 0:
        raise HTTPException(
            status_code=400,
            detail=f"{transaction_type.value} quantity_grams must be positive",
        )
    if transaction_type in NEGATIVE_TRANSACTION_TYPES and quantity_grams >= 0:
        raise HTTPException(
            status_code=400,
            detail=f"{transaction_type.value} quantity_grams must be negative",
        )


def _already_reversed_allocation_ids(
    allocations: list[dict],
    returns: list[dict],
) -> set[str]:
    """Resolve linked reversals and safely pair pre-link legacy return rows."""
    allocation_by_id = {
        str(allocation.get("id")): allocation
        for allocation in allocations
        if allocation.get("id")
    }
    reversed_ids = {
        str(allocation.get("id"))
        for allocation in allocations
        if allocation.get("id") and allocation.get("reversed_by_transaction_id")
    }

    legacy_returns = []
    for return_transaction in returns:
        allocation_id = return_transaction.get("reversal_of_transaction_id")
        if allocation_id and str(allocation_id) in allocation_by_id:
            reversed_ids.add(str(allocation_id))
        else:
            legacy_returns.append(return_transaction)

    # ORDER_RETURN rows created before reversal links mirrored one allocation row.
    # Pair them deterministically so deployment cannot make old releases actionable again.
    for return_transaction in legacy_returns:
        try:
            return_weight = abs(float(return_transaction.get("quantity_grams", 0)))
        except (TypeError, ValueError):
            continue
        return_purity = str(return_transaction.get("purity") or "").upper().strip()
        for allocation in allocations:
            allocation_id = str(allocation.get("id") or "")
            if not allocation_id or allocation_id in reversed_ids:
                continue
            try:
                allocation_weight = abs(float(allocation.get("quantity_grams", 0)))
            except (TypeError, ValueError):
                continue
            if (
                str(allocation.get("purity") or "").upper().strip() == return_purity
                and math.isclose(
                    allocation_weight,
                    return_weight,
                    rel_tol=0.0,
                    abs_tol=1e-6,
                )
            ):
                reversed_ids.add(allocation_id)
                break

    return reversed_ids


async def get_inventory_rate(purity: str, balance: Optional[dict] = None, session=None) -> float:
    """Return a real, positive rate for an inventory movement."""
    balance_rate = (balance or {}).get("current_rate_per_gram", 0)
    try:
        balance_rate = float(balance_rate)
    except (TypeError, ValueError):
        balance_rate = 0

    if math.isfinite(balance_rate) and balance_rate > 0:
        return balance_rate

    latest_rate = await database.db.gold_rates.find_one(
        {"deleted_at": None}, sort=[("rate_date", -1)], session=session
    )
    if latest_rate:
        normalized = purity.upper().replace(" ", "").replace("KT", "K")
        normalized = {
            "999": "24K",
            "916": "22K",
            "833": "20K",
            "750": "18K",
            "585": "14K",
        }.get(normalized, normalized)
        rate_24k = latest_rate.get("rate_24k") or latest_rate.get("rate24k") or 0
        try:
            rate_24k = float(rate_24k)
        except (TypeError, ValueError):
            rate_24k = 0
        if not math.isfinite(rate_24k) or rate_24k <= 0:
            rate_24k = 0
        direct_rates = {
            "24K": rate_24k,
            "22K": latest_rate.get("rate_22k"),
            "20K": latest_rate.get("rate_20k"),
            "18K": latest_rate.get("rate_18k"),
            "14K": latest_rate.get("rate_14k"),
        }
        rate = direct_rates.get(normalized)
        if not rate and rate_24k:
            rate = rate_24k * {
                "24K": 1,
                "22K": 0.92,
                "20K": 0.89,
                "18K": 0.75,
                "14K": 0.585,
            }.get(normalized, 0)

        try:
            rate = float(rate)
        except (TypeError, ValueError):
            rate = 0
        if math.isfinite(rate) and rate > 0:
            return round(rate, 2)

    raise ValueError(f"No valid gold rate found for {purity}. Please sync gold rates first.")


async def get_or_create_balance(purity: str, session=None) -> dict:
    """Get existing balance or create new one for purity atomically"""
    normalized = purity.upper().strip()
    new_balance = GoldInventoryBalance(purity=normalized)
    balance_dict = new_balance.model_dump() if hasattr(new_balance, 'model_dump') else new_balance.dict()

    for _ in range(3):
        kwargs = {
            "upsert": True,
            "return_document": ReturnDocument.AFTER,
        }
        if session is not None:
            kwargs["session"] = session
        balance = await database.db.inventory_balances.find_one_and_update(
            {"purity": normalized},
            {"$setOnInsert": balance_dict},
            **kwargs,
        )

        if balance:
            return balance

    raise HTTPException(status_code=500, detail="Unable to load inventory balance")


async def update_balance(purity: str, quantity_change: float, session=None) -> dict:
    """
    Update balance for purity (atomic operation)

    Returns updated balance
    """
    normalized = purity.upper().strip()
    current_balance = await get_or_create_balance(normalized, session=session)

    # SECURITY FIX #5: Pre-validate before attempting update
    if quantity_change < 0:
        available = current_balance.get("available_stock_grams", 0)
        if available + quantity_change < -1e-6:
            raise ValueError(
                f"Insufficient stock for {normalized}. Available: {available:.3f}g, Requested: {abs(quantity_change):.3f}g"
            )

    last_updated = get_ist_now_isoformat()

    filter_query = {"purity": normalized}
    if quantity_change < 0:
        filter_query["available_stock_grams"] = {"$gte": abs(quantity_change) - 1e-6}

    update_operations = {
        "$inc": {
            "current_stock_grams": quantity_change,
            "available_stock_grams": quantity_change
        },
        "$set": {
            "last_updated": last_updated
        }
    }

    kwargs = {"return_document": ReturnDocument.AFTER}
    if session is not None:
        kwargs["session"] = session
    result = await database.db.inventory_balances.find_one_and_update(
        filter_query,
        update_operations,
        **kwargs,
    )

    if result is None:
        raise ValueError(f"Insufficient available stock for {normalized}.")

    # Post-condition check: negative stock indicates a race condition or filter bug
    # MongoDB transaction abort will revert everything automatically
    if result["current_stock_grams"] < -1e-6 or result["available_stock_grams"] < -1e-6:
        raise ValueError(
            f"Inventory integrity violation for {normalized}: "
            f"current={result['current_stock_grams']:.3f}g, "
            f"available={result['available_stock_grams']:.3f}g. "
            f"Transaction will be aborted automatically."
        )

    return result


@limiter.limit("60/minute")


@router.get("/inventory/balance")
async def get_inventory_balance(
    purity: Optional[str] = None,
    _: dict = Depends(require_inventory_read)
):
    """
    Get current inventory balance

    Returns balance for specific purity or all purities
    """
    try:
        if purity:
            # Single purity
            balance = await get_or_create_balance(purity)
            return {
                "success": True,
                "balance": sanitize_doc(balance)
            }
        else:
            # All purities
            balances = await database.db.inventory_balances.find({}).to_list(None)

            # Calculate totals
            total_stock = sum(b.get("current_stock_grams", 0) for b in balances)
            total_allocated = sum(b.get("allocated_stock_grams", 0) for b in balances)
            total_available = sum(b.get("available_stock_grams", 0) for b in balances)
            total_value = sum(b.get("total_value", 0) for b in balances)

            return {
                "success": True,
                "balances": sanitize_doc(balances),
                "totals": {
                    "total_stock_grams": total_stock,
                    "total_allocated_grams": total_allocated,
                    "total_available_grams": total_available,
                    "total_value": total_value
                }
            }

    except Exception as e:
        logging.error(f"Error fetching inventory balance: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to fetch inventory balance")


@limiter.limit("60/minute")


@router.get("/inventory/transactions")
async def list_transactions(
    purity: Optional[str] = None,
    transaction_type: Optional[TransactionType] = None,
    order_id: Optional[str] = None,
    limit: int = 100,
    _: dict = Depends(require_inventory_read)
):
    """List inventory transactions with filters"""
    try:
        # Build filter
        filter_query = {}
        if purity:
            filter_query["purity"] = purity
        if transaction_type:
            filter_query["transaction_type"] = transaction_type
        if order_id:
            filter_query["order_id"] = order_id

        # Fetch transactions
        transactions = await database.db.inventory_transactions.find(filter_query).sort("created_at", -1).limit(limit).to_list(None)

        return {
            "success": True,
            "transactions": sanitize_doc(transactions),
            "total": len(transactions)
        }

    except Exception as e:
        logging.error(f"Error listing transactions: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to list inventory transactions")


@limiter.limit("60/minute")


@router.post("/inventory/transactions", status_code=201)
async def create_transaction(
    request: CreateInventoryTransactionRequest,
    current_user: dict = Depends(require_inventory_write)
):
    """
    Create inventory transaction

    Records gold movement and updates balance
    """
    try:
        # Validate purity format
        purity_normalized = request.purity.upper().replace(' ', '')

        # Validate quantity (Pydantic allows any float; reject zero / unsafe magnitudes here)
        if request.quantity_grams == 0:
            raise HTTPException(status_code=400, detail="quantity_grams cannot be zero")
        if request.transaction_type in {
            TransactionType.ORDER_ALLOCATION,
            TransactionType.ORDER_RETURN,
        }:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"{request.transaction_type.value} must use the dedicated "
                    "order inventory lifecycle endpoint"
                ),
            )
        validate_transaction_quantity_sign(
            request.transaction_type,
            request.quantity_grams,
        )
        if abs(request.quantity_grams) > 1_000_000:
            raise HTTPException(status_code=400, detail="quantity_grams exceeds safe limit (1,000,000g)")
        if request.rate_per_gram > 1_000_000:
            raise HTTPException(status_code=400, detail="rate_per_gram exceeds safe limit (₹1,000,000/g)")

        # Calculate transaction value
        transaction_value = abs(request.quantity_grams) * request.rate_per_gram

        async with await database.client.start_session() as session:
            async with session.start_transaction():
                updated_balance = await update_balance(
                    purity_normalized,
                    request.quantity_grams,
                    session=session,
                )

                transaction = InventoryTransaction(
                    transaction_type=request.transaction_type,
                    purity=purity_normalized,
                    quantity_grams=request.quantity_grams,
                    rate_per_gram=request.rate_per_gram,
                    transaction_value=transaction_value,
                    order_id=request.order_id,
                    order_number=request.order_number,
                    supplier_id=request.supplier_id,
                    supplier_name=request.supplier_name,
                    reference_number=request.reference_number,
                    notes=request.notes,
                    created_by_id=current_user["id"],
                    created_by_name=current_user["full_name"],
                    balance_after_grams=updated_balance["current_stock_grams"]
                )

                transaction_dict = transaction.model_dump() if hasattr(transaction, 'model_dump') else transaction.dict()
                insert_result = await database.db.inventory_transactions.insert_one(
                    transaction_dict,
                    session=session,
                )
                if not insert_result.inserted_id:
                    logging.error("Failed to record inventory transaction for purity %s", request.purity)
                    raise HTTPException(status_code=500, detail="Failed to record inventory transaction")

                await session.commit_transaction()

        # AUDIT LOG
        await create_audit_log(
            action="inventory_transaction_create",
            resource_type="inventory_transaction",
            resource_id=transaction.id,
            user=current_user,
            details={
                "transaction_type": str(request.transaction_type),
                "purity": purity_normalized,
                "quantity_grams": request.quantity_grams,
                "rate_per_gram": request.rate_per_gram,
                "transaction_value": transaction_value,
                "order_id": request.order_id,
                "supplier_id": request.supplier_id,
                "balance_after_grams": updated_balance.get("current_stock_grams")
            }
        )

        logging.info(f"Inventory transaction created: {transaction.id} - {request.purity} {request.quantity_grams}g by {current_user['full_name']}")

        return {
            "success": True,
            "message": "Transaction recorded successfully",
            "transaction": sanitize_doc(transaction_dict),
            "updated_balance": sanitize_doc(updated_balance)
        }

    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logging.error(f"Error creating transaction: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to create transaction: {str(e)}")


@limiter.limit("60/minute")


@router.post("/inventory/allocate-order")
async def allocate_order(
    order_id: str,
    current_user: dict = Depends(require_inventory_write)
):
    """
    Allocate gold to an order

    Reserves stock for the order (doesn't deduct, just marks as allocated)
    Uses MongoDB transaction for ACID compliance - all allocations succeed or none do.
    
    CRITICAL FIX: All checks including existing allocation check are now inside the transaction
    to prevent race conditions where two concurrent requests could both pass the check.
    """
    # Sanitize order_id to prevent NoSQL injection before using it in any query
    order_id = sanitize_mongodb_input(order_id)

    # Get order first (outside transaction for validation - read-only, safe)
    order = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # Group items by purity and sum weights (pre-calculation, no DB write)
    purity_allocations = {}
    for item in order.get("items", []):
        purity = item.get("purity", "").upper()
        weight = item.get("estimated_weight_grams", 0) * (item.get("quantity") or 1)
        purity_allocations[purity] = purity_allocations.get(purity, 0) + weight

    if not purity_allocations:
        return {
            "success": True,
            "message": "No items to allocate",
            "allocations": []
        }

    # Ensure all balances exist before transaction
    balances_by_purity = {}
    for purity in purity_allocations.keys():
        balances_by_purity[purity] = await get_or_create_balance(purity)

    # Use MongoDB transaction for atomic allocation
    async with await database.client.start_session() as session:
        async with session.start_transaction():
            try:
                # CRITICAL FIX: Check for existing allocation INSIDE the transaction
                # This prevents race condition where two concurrent requests could both
                # pass an outside-transaction check and create duplicate allocations
                existing = await database.db.inventory_transactions.find_one(
                    {
                        "order_id": order_id,
                        "transaction_type": "order_allocation"
                    },
                    session=session
                )

                if existing:
                    await session.abort_transaction()
                    return {
                        "success": True,
                        "message": "Order already allocated",
                        "allocation": sanitize_doc(existing)
                    }

                # Resolve rates only for a new allocation, before any stock write.
                inventory_rates = {}
                for purity, balance in balances_by_purity.items():
                    inventory_rates[purity] = await get_inventory_rate(purity, balance, session=session)

                allocations = []
                created_transactions = []

                for purity, total_weight in purity_allocations.items():
                    # Atomic update within transaction
                    updated_balance = await database.db.inventory_balances.find_one_and_update(
                        {
                            "purity": purity,
                            "available_stock_grams": {"$gte": total_weight - 1e-6}
                        },
                        {
                            "$inc": {
                                "allocated_stock_grams": total_weight,
                                "available_stock_grams": -total_weight
                            },
                            "$set": {"last_updated": get_ist_now_isoformat()}
                        },
                        return_document=ReturnDocument.AFTER,
                        session=session
                    )

                    if not updated_balance:
                        # Transaction will be aborted, no manual rollback needed
                        raise ValueError(
                            f"Insufficient available stock for {purity}. Required: {total_weight}g"
                        )

                    # Create transaction record
                    transaction = InventoryTransaction(
                        transaction_type=TransactionType.ORDER_ALLOCATION,
                        purity=purity,
                        quantity_grams=-total_weight,
                        rate_per_gram=inventory_rates[purity],
                        transaction_value=total_weight * inventory_rates[purity],
                        order_id=order_id,
                        order_number=order.get("order_number"),
                        created_by_id=current_user["id"],
                        created_by_name=current_user["full_name"],
                        balance_after_grams=updated_balance["current_stock_grams"],
                        notes=f"Allocated {total_weight}g {purity} for order {order.get('order_number')}"
                    )

                    transaction_dict = transaction.model_dump() if hasattr(transaction, 'model_dump') else transaction.dict()
                    created_transactions.append(transaction_dict)
                    allocations.append(transaction_dict)

                # Insert all transactions within the same transaction
                if created_transactions:
                    await database.db.inventory_transactions.insert_many(created_transactions, session=session)

                # Commit transaction - all allocations succeed together
                await session.commit_transaction()

                logging.info(f"Inventory allocated for order {order.get('order_number')} (transaction committed)")

                await create_audit_log(
                    action="inventory_allocate_order",
                    resource_type="inventory_allocation",
                    resource_id=order_id,
                    user=current_user,
                    details={
                        "order_id": order_id,
                        "order_number": order.get("order_number"),
                        "allocations": [
                            {
                                "purity": a["purity"],
                                "quantity_grams": abs(a["quantity_grams"]),
                                "rate_per_gram": a["rate_per_gram"],
                                "value": a["transaction_value"]
                            }
                            for a in allocations
                        ],
                        "total_value": sum(a["transaction_value"] for a in allocations)
                    }
                )

                return {
                    "success": True,
                    "message": "Inventory allocated successfully",
                    "allocations": sanitize_doc(allocations)
                }

            except ValueError as e:
                # Abort transaction - all changes rolled back automatically
                await session.abort_transaction()
                logging.warning(f"Inventory allocation failed for order {order_id}: {e}")
                raise HTTPException(status_code=400, detail=str(e))

            except Exception as e:
                # Abort transaction on any error
                await session.abort_transaction()
                logging.error(f"Inventory allocation transaction failed: {e}")
                raise HTTPException(status_code=500, detail=f"Failed to allocate inventory: {str(e)}")


async def _release_order_in_transaction(
    order_id: str,
    current_user: dict,
    session,
) -> dict:
    allocations = await database.db.inventory_transactions.find({
        "order_id": order_id,
        "transaction_type": "order_allocation"
    }, session=session).to_list(None)
    if not allocations:
        return {"success": True, "message": "No allocations to release"}

    existing_returns = await database.db.inventory_transactions.find({
        "order_id": order_id,
        "transaction_type": "order_return",
    }, session=session).to_list(None)
    reversed_allocation_ids = _already_reversed_allocation_ids(
        allocations,
        existing_returns,
    )
    pending_allocations = [
        allocation
        for allocation in allocations
        if str(allocation.get("id") or "") not in reversed_allocation_ids
    ]
    if not pending_allocations:
        return {
            "success": True,
            "message": "Order allocations already released",
            "releases": [],
        }

    releases = []
    for alloc in pending_allocations:
        allocation_id = str(alloc.get("id") or "")
        if not allocation_id:
            raise ValueError("Inventory allocation is missing its transaction id")
        purity = alloc["purity"]
        allocated_weight = abs(alloc["quantity_grams"])
        balance = await get_or_create_balance(purity, session=session)

        allocation_rate = alloc.get("rate_per_gram", 0)
        try:
            allocation_rate = float(allocation_rate)
        except (TypeError, ValueError):
            allocation_rate = 0
        if not math.isfinite(allocation_rate) or allocation_rate <= 0:
            allocation_rate = await get_inventory_rate(purity, balance, session=session)

        transaction = InventoryTransaction(
            transaction_type=TransactionType.ORDER_RETURN,
            purity=purity,
            quantity_grams=allocated_weight,
            rate_per_gram=allocation_rate,
            transaction_value=allocated_weight * allocation_rate,
            order_id=order_id,
            order_number=alloc.get("order_number"),
            reversal_of_transaction_id=allocation_id,
            created_by_id=current_user["id"],
            created_by_name=current_user["full_name"],
            notes=f"Released {allocated_weight}g {purity} from cancelled order"
        )

        # Claim the exact allocation in the same transaction as its balance and
        # return row. with_transaction retries a concurrent write conflict.
        claim_result = await database.db.inventory_transactions.update_one(
            {
                "id": allocation_id,
                "transaction_type": "order_allocation",
                "$or": [
                    {"reversed_by_transaction_id": {"$exists": False}},
                    {"reversed_by_transaction_id": None},
                ],
            },
            {"$set": {
                "reversed_by_transaction_id": transaction.id,
                "reversed_at": get_ist_now_isoformat(),
            }},
            session=session,
        )
        if claim_result.modified_count != 1:
            continue

        updated_balance = await database.db.inventory_balances.find_one_and_update(
            {
                "purity": purity,
                "allocated_stock_grams": {"$gte": allocated_weight - 1e-6}
            },
            {
                "$inc": {
                    "allocated_stock_grams": -allocated_weight,
                    "available_stock_grams": allocated_weight
                },
                "$set": {"last_updated": get_ist_now_isoformat()}
            },
            return_document=ReturnDocument.AFTER,
            session=session
        )
        if not updated_balance:
            raise ValueError(
                f"Insufficient allocated stock for {purity}. Required: {allocated_weight}g"
            )

        transaction_dict = transaction.model_dump() if hasattr(transaction, 'model_dump') else transaction.dict()
        transaction_dict["balance_after_grams"] = updated_balance["current_stock_grams"]
        insert_result = await database.db.inventory_transactions.insert_one(
            transaction_dict, session=session
        )
        if not insert_result.inserted_id:
            raise HTTPException(
                status_code=500,
                detail="Failed to record allocation transaction"
            )
        releases.append(transaction_dict)

    if not releases:
        return {
            "success": True,
            "message": "Order allocations already released",
            "releases": [],
        }

    logging.info(f"Inventory released for order {order_id}")
    
    await create_audit_log(
        action="inventory_release_order",
        resource_type="inventory_release",
        resource_id=order_id,
        user=current_user,
        details={
            "order_id": order_id,
            "releases": [
                {
                    "purity": r["purity"],
                    "quantity_grams": r["quantity_grams"],
                    "reversal_of": r.get("reversal_of_transaction_id")
                }
                for r in releases
            ],
            "total_released_count": len(releases)
        }
    )
    
    return {
        "success": True,
        "message": "Inventory released successfully",
        "releases": sanitize_doc(releases)
    }


@limiter.limit("60/minute")


@router.post("/inventory/release-order")
async def release_order(
    order_id: str,
    current_user: dict = Depends(require_inventory_write)
):
    """Release each order allocation exactly once."""
    order_id = sanitize_mongodb_input(order_id)

    try:
        async with await database.client.start_session() as session:
            async def release_callback(active_session):
                return await _release_order_in_transaction(
                    order_id,
                    current_user,
                    active_session,
                )

            return await session.with_transaction(release_callback)

    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logging.error(f"Error releasing inventory: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to release inventory: {str(e)}")


@limiter.limit("60/minute")


@router.post("/inventory/sync-rates")
async def sync_gold_rates(
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Sync inventory values with current gold rates

    Updates total_value for each purity based on latest rates
    """
    try:
        # Get latest gold rate entry
        latest_rate = await database.db.gold_rates.find_one(
            {"deleted_at": None}, sort=[("rate_date", -1)]
        )

        if not latest_rate:
            return {
                "success": False,
                "message": "No gold rates found. Please add gold rates first."
            }

        # Build rate map from latest gold rate entry
        rate_map = {
            "24K": latest_rate.get("rate_24k", 0),
            "22K": latest_rate.get("rate_22k", 0),
            "20K": latest_rate.get("rate_20k", 0) if latest_rate.get("rate_20k") else 0,
            "18K": latest_rate.get("rate_18k", 0) if latest_rate.get("rate_18k") else 0,
            "14K": latest_rate.get("rate_14k", 0) if latest_rate.get("rate_14k") else 0
        }

        # Update balances
        balances = await database.db.inventory_balances.find({}).to_list(None)
        updated_count = 0

        for balance in balances:
            purity = balance["purity"].upper()
            if purity in rate_map and rate_map[purity] > 0:
                new_rate = rate_map[purity]
                new_value = balance["current_stock_grams"] * new_rate

                await database.db.inventory_balances.update_one(
                    {"purity": balance["purity"]},
                    {
                        "$set": {
                            "current_rate_per_gram": new_rate,
                            "total_value": new_value,
                            "last_updated": get_ist_now_isoformat()
                        }
                    }
                )
                updated_count += 1
                logging.info(f"Updated {purity} inventory: {balance['current_stock_grams']}g × ₹{new_rate}/g = ₹{new_value}")

        logging.info(f"Synced {updated_count} inventory balances with latest gold rates from {latest_rate['rate_date']}")

        return {
            "success": True,
            "message": f"Synced {updated_count} purities with rates from {latest_rate['rate_date']}",
            "rate_date": latest_rate["rate_date"],
            "rate_map": {k: v for k, v in rate_map.items() if v > 0}
        }

    except Exception as e:
        logging.error(f"Error syncing rates: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to sync rates: {str(e)}")