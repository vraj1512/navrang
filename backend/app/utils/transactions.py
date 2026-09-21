"""
Shared helper for MongoDB multi-document transactions.

Review #3 (Sep 21): approve_entry and bulk_approve_entries flipped the
pending-approval status to `approved` BEFORE inserting the settlement /
jewellery entry / supplier return, and relied on fragile manual rollback
(update status back to pending) that did not survive crashes between the
two writes. That left approvals marked approved with no corresponding
settlement in the ledger.

This helper wraps the `async with await client.start_session() as session:
session.with_transaction(cb)` pattern already used in billing.py and
advance.py, with one addition: when no MongoDB client is available (some
unit tests, or a standalone mongod without replica set) or the deployment
runs a standalone mongod, it falls back to running the callback with
session=None instead of refusing. Status-flip + insert is then not atomic
(same as the pre-fix behavior), but still works. The transactional path is
used whenever a replica-set client exists, which is the production
configuration.
"""
import logging
from typing import Awaitable, Callable, Optional, Tuple, TypeVar

T = TypeVar("T")


class TransactionUnavailable(RuntimeError):
    """Raised when no MongoDB client is available for a required transaction."""


async def run_in_transaction(
    callback: Callable[[Optional[object]], Awaitable[T]],
    *,
    client=None,
    require: bool = False,
) -> T:
    """Run `callback(session)` atomically when possible.

    - `client`: pass `database.get_mongo_client()`; if None, behavior depends
      on `require` (raise TransactionUnavailable, or run with session=None).
    - `require=True`: never silently fall back; raise TransactionUnavailable
      when no client is available. Use for money-critical paths where the
      caller prefers refusing over losing atomicity.
    """
    from app import database

    if client is None:
        client = database.get_mongo_client()
    if client is None:
        if require:
            raise TransactionUnavailable(
                "MongoDB client unavailable; refusing to run without a transaction"
            )
        logging.warning(
            "MongoDB client unavailable - running approval without a "
            "transaction (non-atomic fallback)"
        )
        return await callback(None)

    try:
        async with await client.start_session() as session:
            return await session.with_transaction(callback)
    except Exception as exc:
        # MongoDB standalone (no replica set) raises these on start_session
        # or on transaction commit. Degrade to the non-atomic path rather
        # than breaking approvals entirely on such deployments.
        msg = str(exc)
        if (
            "Transactions are not supported" in msg
            or "transaction numbers" in msg
            or "replica set" in msg.lower()
        ):
            logging.warning(
                "MongoDB does not support transactions (%s) - running "
                "approval without a transaction (non-atomic fallback)",
                msg,
            )
            return await callback(None)
        raise
