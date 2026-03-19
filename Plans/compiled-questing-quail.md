# Fix: PyObjectId Pydantic v2 Compatibility Crash

## Context

After the `feat: add Billing/POS module` commit, the backend fails to start entirely — no workers boot, login is broken. Root cause: `billing.py` introduced a `PyObjectId` class using `__modify_schema__`, a Pydantic v1 method that is **not supported in Pydantic v2** (confirmed: `pydantic 2.11`). Gunicorn exits with code 3 (worker failed to boot).

## Error

```
pydantic.errors.PydanticUserError: The `__modify_schema__` method is not supported in Pydantic v2.
Use `__get_pydantic_json_schema__` instead in class `PyObjectId`.
```

## File to Fix

**`backend/app/models/billing.py`** — lines 7–20

## Current (broken) code

```python
class PyObjectId(ObjectId):
    @classmethod
    def __get_validators__(cls):
        yield cls.validate

    @classmethod
    def validate(cls, v):
        if not ObjectId.is_valid(v):
            raise ValueError("Invalid objectid")
        return ObjectId(v)

    @classmethod
    def __modify_schema__(cls, field_schema):
        field_schema.update(type="string")
```

## Fix — Pydantic v2 compatible replacement

Replace the class with a fully v2-compatible implementation:

```python
from pydantic import GetCoreSchemaHandler
from pydantic_core import core_schema as pydantic_core_schema

class PyObjectId(ObjectId):
    @classmethod
    def __get_pydantic_core_schema__(cls, source_type, handler: GetCoreSchemaHandler):
        return pydantic_core_schema.no_info_plain_validator_function(cls.validate)

    @classmethod
    def validate(cls, v):
        if not ObjectId.is_valid(v):
            raise ValueError("Invalid objectid")
        return ObjectId(v)

    @classmethod
    def __get_pydantic_json_schema__(cls, field_schema, handler):
        field_schema.update(type="string")
        return field_schema
```

Also add the new imports at the top of `billing.py`:
- `from pydantic import GetCoreSchemaHandler`
- `from pydantic_core import core_schema as pydantic_core_schema`

## Verification

After the fix:
1. `git push` to deploy
2. On VPS: `docker-compose up -d --build backend`
3. Check logs: `docker-compose logs --tail=20 backend` — should show workers booting, not crashing
4. Login at `https://nj.zexus.co/login` should succeed
