# Testing

> **Status update, 2026-10-27:** the 37 pre-existing failures below are fixed. Fresh runs today:
> backend `1503 passed, 16 skipped` (1519 collected), frontend all suites pass, and the
> production build passes. CI now runs the frontend suite as well as the backend suite. The
> 2026-09-29 baseline is kept below as historical context.
>
> **Status update, 2026-12-18:** the frontend no longer uses CRA/craco. It builds with Vite 7 and
> tests with Vitest (`npx vitest run`), same counts as the last CRA run: 71 files / 579 tests.
> Commands in this file are updated; older `craco` references in dated sections are history.
> See `docs/_verify/cra-to-vite-2026-12-18.md` for the parity evidence.

Measured on **2026-09-29** at commit **f9e02bb2**, clean tree. Numbers are measured, not estimated.

## What to run before you push

| Change area | Minimum |
|---|---|
| Backend | `cd backend && ../.venv311/bin/python -m pytest -q` (full suite, ~7.5s) |
| Frontend | `cd frontend && CI=true REACT_APP_BACKEND_URL=http://localhost:8000 npx vitest run` (~10s) |
| Billing / HUID | Both suites, plus the focused files below |

Focused billing/HUID run (~1.4s):

```bash
cd backend && ../.venv311/bin/python -m pytest -q \
  tests/test_billing_missing_huid.py \
  tests/test_huid_categories.py \
  tests/test_huid_manager_rule.py \
  tests/test_stock_huid_models.py \
  tests/test_billing_rate_splits.py

cd frontend && CI=true REACT_APP_BACKEND_URL=http://localhost:8000 npx vitest run \
  src/features/stock/HuidManagerPicker.test.js \
  src/features/stock/PiecesHuidSection.test.js \
  src/components/billing/InvoiceSplitModal.test.js
```

## Measured baseline

### Backend — 729 tests, 72 files

```
35 failed, 694 passed, 184 warnings in 7.44s
```

No live database and no Docker needed. Tests never call `connect_mongo()`; they replace the
database with in-memory fakes via `monkeypatch`. This was verified with MongoDB *not* listening
on `:27017` and Docker stopped: the suite still runs to completion.

Config: `backend/pytest.ini` (`testpaths = tests`, `addopts = -ra`). Runner: the repo venv
`.venv311` (Python 3.11).

### Frontend — 154 tests, 29 files

```
Test Suites: 2 failed, 27 passed, 29 total
Tests:       2 failed, 152 passed, 154 total
Time:        2.773 s
```

`package.json` defines `"test": "vitest"`, which enters interactive watch mode. A
non-interactive (CI) run needs `npx vitest run` (or `CI=true npm test`).

**`REACT_APP_BACKEND_URL` is mandatory.** Without it, `src/utils/api.js:18` throws at import time
and two extra suites hard-fail, giving 4 failed suites / 150 tests instead of 2 / 154.

## The headline problem

**37 tests fail on a clean HEAD**, and **CI never runs the frontend suite at all**.

`.github/workflows/ci.yml` has two jobs:
1. **backend** — installs requirements, runs `ast.parse` over `app/**/*.py`, then `pytest -v`. Tests are the gate.
2. **frontend** — `npm ci --legacy-peer-deps` then `npm run build` only. `npm test` is never invoked.

So a green CI does **not** mean the tests pass, and frontend test rot is completely invisible.

Two things worth fixing, in this order:
1. Add a frontend test step: `CI=true REACT_APP_BACKEND_URL=http://localhost:8000 npx vitest run`.
2. Burn down the 37 failures (below), then make CI fail on a red tree.

## The 37 pre-existing failures

All reproduce on a clean HEAD and are unrelated to recent work. The root cause is **test drift**:
tests were written against older signatures and were not updated when the source moved.

| Test | Last touched | Source it drives | Source last touched |
|---|---|---|---|
| `test_billing_finalize_transaction.py` | 2026-08-11 | `routers/billing.py` | 2026-09-28 |
| `test_rag_openai.py` | 2026-08-03 | `services/rag_service.py` | 2026-09-28 |
| `src/pages/AdvanceMoney.test.js` | 2026-07-22 | `src/pages/AdvanceMoney.js` | 2026-09-24 |
| `src/components/Sidebar.test.js` | 2026-08-25 | `src/components/Sidebar.js` | 2026-09-28 |

### Backend — 35 failures

**Group A (~24): the in-memory test double is stale.** Mechanical to fix: teach each fake the
current helper signature.

- `test_billing_finalize_transaction.py` (12) — the fake collection breaks with
  `Collection.find_one() got multiple values for argument 'session'` and
  `'Collection' object has no attribute 'delete_one'`. `billing.py:4679` turns that into a
  defensive `500 Finalization failed safely`. Two tests also assert 409 where the app now
  correctly returns a defensive 500 (`test_billing_finalize_transaction.py:496`, `:521`).
- `test_billing_invoice_corrections.py` (4) — same two fake problems
  (`billing.py:4097`, `billing.py:1695`).
- `test_billing_reversal_transactions.py` (8) — `_delete_finalized_invoice_in_transaction()`
  gained a required `restore_stock` argument; the tests still call the old signature.
- `test_advance_use_safety.py` (1) — `advance.py:142` needs `db.customers`; the
  `SimpleNamespace` fake does not have it.
- `test_stock_report.py` (1) and `test_stock_og_net_weight.py` (1) — `stock_report.py:204`
  needs `count_documents`; the fake does not have it.

**Group B (~11): source behaviour changed, expectations were not updated.** Needs a judgement
call per case.

- `test_billing_stock_safety.py` (5) — `DID NOT RAISE HTTPException`: the invoice path no longer
  rejects those inputs at that layer (`test_billing_stock_safety.py:51`).
- `test_rag_openai.py` (3) — `rag_service` no longer exposes `_openai_client`; one test asserts
  an old fallback string (`:103`, `:211`); `rag_service.py:598` awaits a non-awaitable stub.
- `test_scheduler_heartbeat.py` (1) — **this one is real source drift, not a stale test.**
  `refresh_rag_index` is registered in `worker.py` but has no `JOB_MAX_AGE_SECONDS` entry
  (`test_scheduler_heartbeat.py:69`), so its staleness is not monitored. Fix the source.

### Frontend — 2 failures

1. `src/components/Sidebar.test.js` — *"uses the approved workflow order without linking legacy
   dashboards"*. The test greps the source for `label: 'Home'`, but `Sidebar.js:50` now emits
   `label: 'Dashboard'`, so `indexOf` is `-1` and the ordering assertion fails. Stale test vs a
   renamed nav label.
2. `src/pages/AdvanceMoney.test.js` — *"reuses one create key after a failed response"*. The test
   mocks `SecondFirmContext` but not `AuthContext`, and `AdvanceMoney.js:28` added a `useAuth()`
   call, so the component throws `useAuth must be used within an AuthProvider`. Stale test: needs
   an AuthProvider wrapper or a mock.

## Conventions

### Backend

- One file per concern: `backend/tests/test_<area>.py`, plain `def test_*` functions.
- **No DB fixtures.** Each module sets the same `os.environ.setdefault(...)` preamble (JWT secret,
  dummy R2 creds, `MONGO_URL`, `DB_NAME`) *before* importing app code, then builds in-memory doubles.
- The database is replaced via `monkeypatch` on the module's `database` handle:

  ```python
  monkeypatch.setattr(advance.database, "db", db)
  monkeypatch.setattr(advance.database, "get_mongo_client", lambda: FakeClient(db))
  monkeypatch.setattr(advance, "create_audit_log", AsyncMock())
  monkeypatch.setattr(advance, "verify_firm_access", lambda firm_id, _request: firm_id)
  ```

- Fakes implement only the methods the router calls. **This is exactly what rots** when a helper
  starts calling a new method or passing `session=`. When you add such a call, update the fakes.
- `tests/conftest.py` has an autouse fixture `_reset_rate_limit_state` that swaps slowapi's storage
  for a deterministic in-process one, so rate-limit tests do not depend on timing.
- Pure functions need no mocking at all:

  ```python
  from app.utils.money_utils import money_round

  def test_money_round_half_up_not_bankers():
      assert float(money_round(2.675)) == 2.68
      assert float(money_round("7318.499")) == 7318.50
  ```

### Frontend

- One `*.test.js` next to the component or util it tests.
- Several are **source-text assertions** (`fs.readFileSync` plus a grep). Fast but brittle to
  renames, and the current cause of one failure.
- Component tests use React 19 `createRoot` + `act` directly, with heavy `jest.mock` of
  `lucide-react`, `sonner`, `react-router-dom` and `../utils/api`. No React Testing Library.
- `AuthContext` is the most commonly forgotten mock. If a component calls `useAuth()`, the test
  needs a provider wrapper or an explicit `jest.mock`.

## Docker

There is **no test service** in `docker-compose.yml`. The compose stack is the production stack,
with an authenticated replica-set Mongo and a password-protected Redis. Do not run tests against
it, and do not bring it up locally just to run tests: the backend suite does not need it.

The suite sets `MONGO_URL=mongodb://localhost:27017` and `DB_NAME=test_db`, so nothing can reach
a live host even by accident.