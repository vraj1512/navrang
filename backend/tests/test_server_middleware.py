import asyncio
import os

os.environ.setdefault('JWT_SECRET_KEY', 'd1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2')
os.environ.setdefault('R2_ACCOUNT_ID', 'dummy_id')
os.environ.setdefault('R2_ACCESS_KEY_ID', 'dummy_key')
os.environ.setdefault('R2_SECRET_ACCESS_KEY', 'dummy_secret')
os.environ.setdefault('R2_BUCKET_NAME', 'dummy_bucket')
os.environ.setdefault('MONGO_URL', 'mongodb://localhost:27017')
os.environ.setdefault('DB_NAME', 'test_db')
os.environ.setdefault('OPENAI_API_KEY', 'test-openai-key')

from fastapi import Request
from server import add_security_headers


def request():
    return Request({"type": "http", "method": "GET", "path": "/test", "headers": [], "query_string": b""})


def test_client_disconnect_is_not_logged_as_unhandled_error():
    async def disconnected(_request):
        raise RuntimeError("No response returned.")

    response = asyncio.run(add_security_headers(request(), disconnected))

    assert response.status_code == 499


def test_real_runtime_errors_are_not_hidden():
    async def broken(_request):
        raise RuntimeError("database connection failed")

    try:
        asyncio.run(add_security_headers(request(), broken))
    except RuntimeError as exc:
        assert str(exc) == "database connection failed"
    else:
        raise AssertionError("real runtime error was swallowed")
