"""Angel One multi-account monitor — admin-only API.

All routes require the admin role: these accounts hold the owner's money.
The surface is strictly read + credential management. There is no order
placement endpoint anywhere in this router or the underlying service.

Credentials (SmartAPI api_key, PIN, TOTP seed) are write-only: accepted on
create/update, encrypted at rest, never returned by any endpoint.
"""

from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.dependencies import require_role
from app.models.user import UserRole
from app.services import angel_one_service as svc
from app.utils.audit import create_audit_log

router = APIRouter(prefix="/angel-one", tags=["Angel One Monitor"])
log = logging.getLogger(__name__)

_admin = require_role([UserRole.ADMIN])


class AccountCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str = Field(default="", max_length=60)
    client_code: str = Field(min_length=1, max_length=20)
    api_key: str = Field(min_length=1, max_length=200)
    pin: str = Field(min_length=4, max_length=6)
    totp_secret: str = Field(min_length=8, max_length=128)


class AccountUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: Optional[str] = Field(default=None, max_length=60)
    enabled: Optional[bool] = None
    api_key: Optional[str] = Field(default=None, max_length=200)
    pin: Optional[str] = Field(default=None, min_length=4, max_length=6)
    totp_secret: Optional[str] = Field(default=None, min_length=8, max_length=128)


def _http_error(exc: Exception) -> HTTPException:
    if isinstance(exc, svc.AngelOneAuthError):
        return HTTPException(status_code=502, detail=f"Angel One login failed: {exc}")
    if isinstance(exc, svc.AngelOneError):
        return HTTPException(status_code=502, detail=str(exc))
    return HTTPException(status_code=400, detail=str(exc))


@router.get("/accounts")
async def get_accounts(_: dict = Depends(_admin)):
    """All accounts + cached per-account summaries + combined totals."""
    return await svc.angel_one_monitor.summary()


@router.post("/accounts")
async def create_account(body: AccountCreate, user: dict = Depends(_admin)):
    try:
        account = await svc.add_account(
            label=body.label, client_code=body.client_code, api_key=body.api_key,
            pin=body.pin, totp_secret=body.totp_secret, user=user,
        )
    except ValueError as exc:
        raise _http_error(exc)
    await create_audit_log(
        action="create", resource_type="angel_one_account",
        resource_id=account["id"], user=user,
        details={"client_code": account["client_code"], "label": account["label"]},
    )
    # Verify immediately so the admin sees a real login result, not just a save.
    try:
        snapshot = await svc.angel_one_monitor.fetch_snapshot(account["id"], force_login=True)
        account["login_test"] = {"ok": True, "summary": snapshot["summary"]}
    except (svc.AngelOneError, ValueError) as exc:
        account["login_test"] = {"ok": False, "error": str(exc)}
    return account


@router.patch("/accounts/{account_id}")
async def patch_account(account_id: str, body: AccountUpdate, user: dict = Depends(_admin)):
    try:
        account = await svc.update_account(
            account_id, label=body.label, enabled=body.enabled,
            api_key=body.api_key, pin=body.pin, totp_secret=body.totp_secret,
        )
    except ValueError as exc:
        raise _http_error(exc)
    await create_audit_log(
        action="update", resource_type="angel_one_account", resource_id=account_id,
        user=user,
        details={"fields": sorted(k for k, v in body.model_dump().items()
                                  if v is not None and k not in {"api_key", "pin", "totp_secret"}),
                 "secrets_rotated": any(v for k, v in body.model_dump().items()
                                        if k in {"api_key", "pin", "totp_secret"})},
    )
    return account


@router.delete("/accounts/{account_id}")
async def remove_account(account_id: str, user: dict = Depends(_admin)):
    doc = await svc.get_account(account_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Account not found")
    await svc.delete_account(account_id)
    await create_audit_log(
        action="delete", resource_type="angel_one_account", resource_id=account_id,
        user=user, details={"client_code": doc.get("client_code")},
    )
    return {"deleted": True}


@router.post("/accounts/{account_id}/refresh")
async def refresh_account(account_id: str, _: dict = Depends(_admin)):
    """Fresh login-if-needed + funds/holdings/positions/orders snapshot."""
    try:
        return await svc.angel_one_monitor.fetch_snapshot(account_id)
    except (svc.AngelOneError, ValueError) as exc:
        raise _http_error(exc)


@router.post("/refresh-all")
async def refresh_all(_: dict = Depends(_admin)):
    """Log into every enabled account and refresh all snapshots."""
    return await svc.angel_one_monitor.refresh_all()


@router.get("/accounts/{account_id}")
async def account_detail(account_id: str, _: dict = Depends(_admin)):
    try:
        return await svc.angel_one_monitor.account_detail(account_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
