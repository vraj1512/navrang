from app.routers import auth


def test_five_wrong_codes_lock_only_that_user():
    auth._FIRM_FAILS.clear()
    for _ in range(auth._FIRM_FAIL_LIMIT):
        assert auth._firm_lock_remaining("u1") == 0
        auth._record_firm_failure("u1")

    remaining = auth._firm_lock_remaining("u1")

    assert 0 < remaining <= auth._FIRM_LOCK_SECONDS
    assert auth._firm_lock_remaining("u2") == 0


def test_old_failures_expire_and_free_the_user():
    auth._FIRM_FAILS.clear()
    for _ in range(auth._FIRM_FAIL_LIMIT):
        auth._record_firm_failure("u3")
    auth._FIRM_FAILS["u3"] = [t - auth._FIRM_LOCK_SECONDS - 1 for t in auth._FIRM_FAILS["u3"]]

    assert auth._firm_lock_remaining("u3") == 0
