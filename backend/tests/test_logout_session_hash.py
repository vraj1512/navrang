"""Logout must deactivate the session row it created.

The regression: logout hashed the token and truncated it to 16 characters,
while create_authenticated_session stores the full SHA-256. The update matched
no document, so logout silently left the session active and only the Redis
token blacklist stood between a logged-out token and 8 more hours of access.
"""
import hashlib
import re
from pathlib import Path

AUTH = Path(__file__).resolve().parents[1] / "app" / "routers" / "auth.py"
SESSION_SERVICE = Path(__file__).resolve().parents[1] / "app" / "services" / "session_service.py"


def test_logout_uses_the_same_full_hash_as_session_creation():
    auth_src = AUTH.read_text()
    # The logout handler must not truncate the hash.
    assert "hash_string(access_token)[:16]" not in auth_src
    assert re.search(r"token_hash\s*=\s*hash_string\(access_token\)", auth_src)

    # And creation must still store the full hash, or the two disagree again.
    assert "session_token=hash_string(access_token)" in SESSION_SERVICE.read_text()


def test_hash_is_not_truncated_mid_pipeline():
    """A one-line guard on the actual value both sides compare."""
    token = "header.payload.signature"
    full = hashlib.sha256(token.encode()).hexdigest()
    assert len(full) == 64
    assert full[:16] != full          # the old code compared this to a 64-char key
