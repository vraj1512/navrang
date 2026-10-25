import logging
import pytest
import os
import time


os.environ.setdefault(
    "JWT_SECRET_KEY",
    "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
)
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")
os.environ.setdefault("OPENAI_API_KEY", "test-openai-key")

# slowapi limiter decorators raise at import time on endpoints without a
# Request argument, and many legacy endpoints lack it. Keep replacing the
# Limiter class for the test suite, but make the shim fully functional:
#
#   - Decorators come from the real slowapi implementation (we subclass it),
#     so decorated endpoints genuinely enforce their limits in tests. The
#     old shim returned a pass-through, which made any rate-limit test
#     vacuous.
#   - Counting goes through a deterministic in-process storage subclassing
#     the limits library's Storage ABC (required by FixedWindowRateLimiter).
#     The window start is frozen on first hit, so tests cannot flake near a
#     real minute boundary and repeated hits accumulate within a test.
#
# All currently decorated endpoints (login, verify-firm, webauthn x2) take a
# `request` parameter, so slowapi's import-time signature check passes. If a
# future decorator lands on a legacy endpoint lacking `request`, import fails
# loudly there instead of silently disabling enforcement.
try:
    import slowapi
    from limits.storage import Storage
    from limits.strategies import FixedWindowRateLimiter
    from slowapi.extension import Limiter as _RealLimiter

    class _DeterministicStorage(Storage):
        """In-process fixed-window counter storage for tests.

        Implements the synchronous Storage ABC from the `limits` library
        (FixedWindowRateLimiter asserts isinstance(storage, Storage)).
        Windows start when the bucket is created and never advance with
        wall time, so a test gets exactly N requests before 429.
        """

        STORAGE_SCHEME = ["deterministic"]

        def __init__(self):
            super().__init__()
            self._counters = {}

        @property
        def base_exceptions(self):
            return (KeyError, ValueError)

        def _bucket(self, key):
            return self._counters.setdefault(key, {"start": time.time(), "n": 0})

        def incr(self, key, expiry, amount=1):
            b = self._bucket(key)
            b["n"] += int(amount or 1)
            b["expiry"] = expiry
            return b["n"]

        def get(self, key):
            return self._bucket(key)["n"]

        def get_expiry(self, key):
            b = self._bucket(key)
            return b.get("start", 0) + float(b.get("expiry", 60))

        def check(self):
            return True

        def reset(self):
            self._counters.clear()
            return 1

        def clear(self, key):
            self._counters.pop(key, None)

    class _TestLimiter(_RealLimiter):
        """Real slowapi Limiter with deterministic in-process storage.

        Subclassing (rather than duck-typing) keeps every private
        name-mangled helper the decorator machinery needs. Only the storage
        backend is swapped for a deterministic one after construction, and
        the window never advances with wall time, so tests are
        timing-independent.
        """

        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self._storage = _DeterministicStorage()
            # `limiter` is a read-only property over _limiter (it returns the
            # fallback strategy when storage is dead, so it cannot just be
            # assigned). Replace both the storage and the strategy that reads
            # from it.
            self._storage_dead = False
            self._in_memory_fallback_enabled = False
            self._limiter = FixedWindowRateLimiter(self._storage)

    slowapi.Limiter = _TestLimiter

    import pytest

    @pytest.fixture(autouse=True)
    def _reset_rate_limit_state():
        """Reset rate-limit counters around every test.

        Any test that trips a limit must not poison later tests sharing the
        same key. Yields the app limiter so tests can also clear explicitly.
        """
        from app.utils.rate_limiter import limiter as app_limiter

        storage = getattr(app_limiter, "_storage", None)
        if storage is not None and hasattr(storage, "reset"):
            storage.reset()
        yield app_limiter
        if storage is not None and hasattr(storage, "reset"):
            storage.reset()

except Exception:  # pragma: no cover - slowapi absent in some environments
    pass


@pytest.fixture(autouse=True)
def _isolate_database_globals():
    """Reset the module-level MongoDB globals around every test.

    The TestClient-based tests start the app lifespan, which creates a Motor
    client bound to the TestClient's own event loop; on exit that loop closes
    but the client survives on the module. The next test that opens a session
    (e.g. stock tally) then gets "Event loop is closed" from Motor's executor.
    Restoring the pre-test globals gives every test the same clean starting
    state; TestClient tests reconnect through their own lifespan, and every
    other test patches these globals itself.
    """
    from app import database

    client, db = database.client, database.db
    yield
    database.client, database.db = client, db
