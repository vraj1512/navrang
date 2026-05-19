# Atomic Money Operations — Pattern

**Tags:** pattern, concurrency, debits, advances

## The Pattern

Financial mutations that modify two related fields (e.g. paid_amount + remaining_amount, used_amount + remaining_amount) MUST update both in a single `find_one_and_update` call with a guard condition. Never split across two calls.

## Correct form

```python
result = await db.collection.find_one_and_update(
    {"id": doc_id, "remaining_amount": {"$gte": payment_amount}},  # guard
    {"$inc": {
        "paid_amount": payment_amount,         # credit
        "remaining_amount": -payment_amount,   # debit — SAME operation
    }},
    return_document=True
)
if not result:
    raise HTTPException(409, "Insufficient balance / race condition")
```

## Locations using this pattern correctly

- `debits.py` record_debit_payment() — fixed BUG-003
- `billing.py` finalize_invoice() advance deduction — uses same pattern

## Bug history

- **BUG-002** (`billing.py:732`) — fallback advance restore credited FULL `advance_amount` to EVERY advance in `used_in_invoices`. Fixed with 3-branch logic (0/1/many advances).
- **BUG-003** (`debits.py:239`) — `remaining_amount` was decremented in a separate `update_one` 40 lines after the atomic guard, opening a race window. Fixed by adding `remaining_amount` decrement to the same `$inc`.
