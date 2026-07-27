# User Access System v2

Date: 2026-07-27

## Why This Was Needed

The production `users` collection contained a mixture of old IDs such as
`module2`, `module3`, and `module7`, while the current React app expected names
such as `jewellery`, `settlements`, and `installments`. The compatibility map
existed only in comments, so staff appeared to have very little usable access.

Access enforcement was also split across three inconsistent layers:

- React route and sidebar visibility.
- Broad backend roles (`admin`, `staff`, `karigar`).
- A partial `allowed_modules` list that some APIs ignored.

The `manager` role was treated as staff in React but rejected by many FastAPI
role dependencies.

## Access Model

`users.allowed_modules` remains the stored field to avoid a risky production
data migration. Its entries are now treated as permission IDs.

There are two permission types:

- **Module permissions** open a workspace and grant its established safe
  baseline, for example `pos`, `billing`, `customers`, or `inventory_write`.
- **Action permissions** delegate one server operation, for example
  `billing.finalize`, `stock.print`, or `stock.delete`.

Critical actions are never implied by broad modules:

- `billing.edit_finalized`
- `billing.delete_finalized`
- `stock.delete`
- `stock.melt`
- system, purge, and owner-grade invoice repair endpoints

Admins continue to bypass permission checks. Managers inherit staff route
eligibility but still need assigned modules/actions. Karigars remain limited to
their workshop paths and self-scoped order behavior.

## Legacy Compatibility

The resolver translates old stored IDs at read time:

| Legacy | Canonical |
| --- | --- |
| `module1` | `suppliers` |
| `module2` | `jewellery` |
| `module3` | `settlements` |
| `module4` | `ledger` |
| `module5` | `purge` |
| `module6` | `customers` |
| `module7` | `installments` |

No production write is required for this compatibility. When an admin next
saves a user's access, canonical IDs are persisted automatically.

Pre-v2 staff also retain the workspaces that were historically open through
broad role checks (`pos`, `billing`, `customers`, `customer_finance`, and
`suppliers`). This compatibility baseline is returned in the editor so the
first v2 save preserves current operations. After that save, only the explicit
v2 selection applies.

## Access Profiles

Profiles are server-owned and returned by `GET /api/users/access/catalog`:

- Cashier / Billing
- Inventory Staff
- Accounts Staff
- Senior Manager
- Karigar

Profiles are starting points, not permanent role locks. Admin can apply a
profile and then change individual permissions. Bulk enable intentionally skips
critical permissions; those must be selected one by one.

## Backend Enforcement

The shared resolver in `backend/app/permissions.py` is used by FastAPI
dependencies. It now protects:

- Billing view, draft creation, estimate management, finalization, finalized
  correction, and finalized cancellation.
- Stock view, create, edit, status, RFID, print, delete, and melt operations.
- Supplier, customer, advance, debit, and installment APIs.
- Existing jewellery, settlements, ledger, reports, orders, approvals,
  inventory, stock import, and cash-flow module dependencies.

Denied module/action requests create an `access_denied` audit event with user,
method, path, permission, timestamp, and IP address.

## Tracking

`GET /api/users/{user_id}/activity` provides an admin-only redacted timeline
from `audit_logs`, including:

- Total events and top actions.
- Last successful login.
- Access-denied count.
- Active session count.
- Paginated ERP/security events.

The User Management Activity panel combines this with device sessions. Secret,
token, cookie, password, and credential-like audit fields are redacted before
returning details to the browser.

Per-device revocation is now enforced during authentication by checking the
current cookie's session hash. Expired/revoked sessions fail with HTTP 401.
Compound indexes support the new session lookup and active-expiry queries.

## MongoDB Fields

The following additive user fields are written on create/access update:

- `permission_profile`
- `access_version` (`2` for v2 saves)
- `permissions_updated_at`
- `permissions_updated_by`

API responses also include computed `effective_permissions`; this value is not
required to be stored in MongoDB.

## Deployment Behavior

There is no destructive migration and no financial collection is modified.
Existing users continue to authenticate. Permission changes are read from the
user document on every request, so server enforcement changes immediately;
the user may need to refresh the app for newly granted navigation items to
appear.
