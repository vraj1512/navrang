"""The BIS hallmarking charge must be one number everywhere.

The owner ruled (2026-09-29) that the statutory rate is **Rs. 75 per physical
piece**. The value had drifted across three hand-copied sites:

  * `routers/stock.py` charged Rs. 75 per piece (correct),
  * `GET /config/tax-rates` advertised `default_charge_per_piece: 45`,
  * the invoice footer printed "Hallmarking charges Rs. 45/- per piece",

so the printed bill stated a different amount than the customer was charged.

These tests pin every backend copy to the single source of truth in
`app/utils/gold_rates.py` so it cannot silently diverge again. If a future
change moves the rate, update the constant and these tests together.

The frontend mirrors the rate in `frontend/src/features/stock/posAddons.js`
(`HALLMARK_RATE_PER_PIECE`); both must move together.
"""
import asyncio
import importlib.util
from pathlib import Path

from app.utils.gold_rates import HALLMARK_RATE_PER_PIECE

BACKEND = Path(__file__).resolve().parents[1]


def _load(module_name: str, relative_path: str):
    """Load a router by path, the convention used by other tests in this suite."""
    spec = importlib.util.spec_from_file_location(module_name, BACKEND / relative_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --------------------------------------------------------------- the constant --


def test_the_owner_ruled_75_per_piece():
    assert HALLMARK_RATE_PER_PIECE == 75.0


# ------------------------------------------------- what the customer is charged --


def test_stock_charges_75_per_physical_piece():
    stock = _load("hallmark_rate_stock", "app/routers/stock.py")
    addons = stock._canonicalize_stock_addons(
        [{"addon_type": "Hallmark", "quantity": 1, "rate": 1, "amount": 1}], 3
    )
    hallmark = [a for a in addons if a["addon_type"] == "Hallmark"]
    assert len(hallmark) == 1, "exactly one statutory Hallmark row may exist"
    assert hallmark[0]["rate"] == 75.0
    assert hallmark[0]["amount"] == 225.0, "3 pieces at 75 each"
    assert stock._rollup_stock_addons(addons)["hallmark_charges"] == 225.0


def test_a_caller_cannot_override_the_statutory_rate():
    """A client sending its own rate must not be able to change what is charged."""
    stock = _load("hallmark_rate_stock_override", "app/routers/stock.py")
    addons = stock._canonicalize_stock_addons(
        [{"addon_type": "Hallmark", "quantity": 2, "rate": 999, "amount": 1998}], 2
    )
    hallmark = [a for a in addons if a["addon_type"] == "Hallmark"][0]
    assert hallmark["rate"] == HALLMARK_RATE_PER_PIECE
    assert hallmark["amount"] == 150.0


def test_stock_import_uses_the_same_constant():
    stock_import = _load("hallmark_rate_stock_import", "app/routers/stock_import.py")
    assert stock_import.HALLMARK_RATE_PER_PIECE == HALLMARK_RATE_PER_PIECE


# ---------------------------------------------------------- what we advertise --


def test_tax_rate_config_advertises_the_charged_amount():
    """GET /config/tax-rates must not advertise a different rate than we charge."""
    gold_rates = _load("hallmark_rate_gold_rates", "app/routers/gold_rates.py")
    payload = asyncio.new_event_loop().run_until_complete(gold_rates.get_tax_rates(None))
    assert payload["hallmark"]["default_charge_per_piece"] == HALLMARK_RATE_PER_PIECE


# --------------------------------------------------------------- what we print --


def test_invoice_footer_prints_the_charged_amount():
    """The printed bill must not state a different amount than the one billed.

    This is a source assertion on purpose: the number is baked into an
    f-string inside a ReportLab drawing routine, so there is no return value to
    assert against. It is the exact bug this module exists to prevent.
    """
    source = (BACKEND / "app" / "services" / "pdf_generator.py").read_text()

    assert "Rs. 45" not in source, (
        "pdf_generator still hardcodes the old Rs. 45 hallmark charge; it must "
        "be printed from HALLMARK_RATE_PER_PIECE"
    )
    assert "Hallmarking charges Rs. {HALLMARK_RATE_PER_PIECE" in source, (
        "the invoice footer must interpolate HALLMARK_RATE_PER_PIECE so the "
        "printed amount cannot drift from the charged amount"
    )


def test_no_backend_module_hardcodes_the_old_rate():
    """Guard the whole backend, not just the files we know about today."""
    offenders = []
    for path in (BACKEND / "app").rglob("*.py"):
        text = path.read_text()
        for lineno, line in enumerate(text.splitlines(), start=1):
            if "hallmark" not in line.lower():
                continue
            # Any hallmark line that mentions 45 as a money amount is suspect.
            if "45" in line and "0.45" not in line:
                offenders.append(f"{path.relative_to(BACKEND)}:{lineno}: {line.strip()}")
    assert offenders == [], (
        "a hallmark line still mentions 45; the statutory rate is 75:\n"
        + "\n".join(offenders)
    )