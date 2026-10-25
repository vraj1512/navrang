import os

import pytest
from pydantic import ValidationError

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.models.stock import (
    PrintJobStatusUpdate,
    PrintQueueRequest,
    RfidScanRequest,
    RfidVerifyRequest,
)


def test_rfid_scan_request_requires_one_to_500_epcs():
    with pytest.raises(ValidationError):
        RfidScanRequest(epcs=[])

    with pytest.raises(ValidationError):
        RfidScanRequest(epcs=["A"] * 501)

    request = RfidScanRequest(epcs=["A"], expected_tag_numbers=[14001])
    assert request.tid_by_epc == {}


def test_rfid_verify_request_restricts_source():
    request = RfidVerifyRequest(rfid_epc="0" * 24, verification_token="x" * 32)
    assert request.source == "manual"

    with pytest.raises(ValidationError):
        RfidVerifyRequest(rfid_epc="0" * 24, verification_token="x" * 32, source="unknown")


def test_print_queue_allows_exactly_one_copy():
    request = PrintQueueRequest(tag_number=14001)
    assert request.copies == 1
    assert request.force_reprint is False

    with pytest.raises(ValidationError):
        PrintQueueRequest(tag_number=14001, copies=2)


def test_print_job_status_restricts_terminal_statuses():
    assert PrintJobStatusUpdate(status="printed").status == "printed"
    assert PrintJobStatusUpdate(status="failed", error="offline").error == "offline"

    with pytest.raises(ValidationError):
        PrintJobStatusUpdate(status="printing")
