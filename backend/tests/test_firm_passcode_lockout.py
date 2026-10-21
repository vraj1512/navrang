import asyncio
from types import SimpleNamespace

from app.routers import auth


class FakeFailures:
    def __init__(self):
        self.docs = {}

    async def update_one(self, flt, update, upsert=False):
        doc = self.docs.setdefault(flt["user_id"], {"at": []})
        doc["at"] = (doc["at"] + update["$push"]["at"]["$each"])[-10:]

    async def find_one(self, flt):
        return self.docs.get(flt["user_id"])

    async def delete_one(self, flt):
        self.docs.pop(flt["user_id"], None)


def _use_fake_db(monkeypatch):
    fake = FakeFailures()
    monkeypatch.setattr(auth.database, "db", SimpleNamespace(firm_failures=fake))
    monkeypatch.setattr(auth, "_FIRM_FAILS", {})
    return fake


def test_five_wrong_codes_lock_only_that_user(monkeypatch):
    _use_fake_db(monkeypatch)

    for _ in range(auth._FIRM_FAIL_LIMIT):
        assert asyncio.run(auth._firm_lock_remaining("u1")) == 0
        asyncio.run(auth._record_firm_failure("u1"))

    remaining = asyncio.run(auth._firm_lock_remaining("u1"))

    assert 0 < remaining <= auth._FIRM_LOCK_SECONDS
    assert asyncio.run(auth._firm_lock_remaining("u2")) == 0


def test_success_clears_the_lock(monkeypatch):
    fake = _use_fake_db(monkeypatch)
    for _ in range(auth._FIRM_FAIL_LIMIT):
        asyncio.run(auth._record_firm_failure("u3"))

    asyncio.run(fake.delete_one({"user_id": "u3"}))

    assert asyncio.run(auth._firm_lock_remaining("u3")) == 0


def test_old_failures_expire(monkeypatch):
    fake = _use_fake_db(monkeypatch)
    for _ in range(auth._FIRM_FAIL_LIMIT):
        asyncio.run(auth._record_firm_failure("u4"))
    fake.docs["u4"]["at"] = [t - auth._FIRM_LOCK_SECONDS - 1 for t in fake.docs["u4"]["at"]]

    assert asyncio.run(auth._firm_lock_remaining("u4")) == 0
