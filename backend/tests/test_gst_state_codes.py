"""
Unit tests for app/utils/gst_state_codes.py — GST state-code lookups used to
decide CGST/SGST (intra-state) vs IGST (inter-state) on B2B invoices.
Pure dict lookups, no DB.
"""
import importlib.util
import os

# Load by file path — gst_state_codes.py is pure dicts/strings, no app deps.
# Avoids app/utils/__init__.py pulling in security/db modules.
_MOD_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "app", "utils", "gst_state_codes.py",
)
_spec = importlib.util.spec_from_file_location("gst_state_codes", _MOD_PATH)
gst_state_codes = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gst_state_codes)

code_for_state = gst_state_codes.code_for_state
state_for_code = gst_state_codes.state_for_code
state_code_from_gstin = gst_state_codes.state_code_from_gstin


def test_code_for_state_defaults_to_gujarat_24():
    # Home state — unknown/empty falls back to "24" (Gujarat)
    assert code_for_state("") == "24"
    assert code_for_state("Some Unknown Place") == "24"


def test_code_for_state_case_and_space_insensitive():
    assert code_for_state("  gujarat ") == "24"


def test_state_for_code_roundtrip():
    code = code_for_state("Gujarat")
    assert state_for_code(code) == "Gujarat"


def test_state_for_code_zero_pads():
    # single-digit input padded to 2 chars before lookup
    assert state_for_code("9") == state_for_code("09")


def test_state_code_from_gstin_first_two_digits():
    # 24 = Gujarat GSTIN prefix
    assert state_code_from_gstin("24AAKFN2459A1ZK") == "24"


def test_state_code_from_gstin_empty_safe():
    assert state_code_from_gstin("") == ""
    assert state_code_from_gstin(None) == ""
