"""
Single source of truth for the 21K gold rate derivation.

Review #5 (Sep 21): the 21K rate was computed as `rate_24k * 0.875` in six
hand-copied places (orders.py, gold_rates.py, gold_rate model,
stock_gallery_pricing.py, POSNew.js, stockToPosItem.js, POS.js). If business
ever changes the factor (e.g. to 21/24 = 0.875 exactly vs a market
convention), every copy had to be found and updated in sync across backend
and frontend. This module is the only place the backend factor lives.

21K = 21/24 fine gold = 0.875 purity. The factor is intentionally the exact
rational 21/24, expressed as the string "0.875" so Decimal conversions are
exact (no binary-float representation error).

Frontend mirrors this constant in frontend/src/utils/goldRates.js
(GOLD_21K_FACTOR). The two must be changed together if ever adjusted.
"""
from decimal import Decimal

# BIS hallmarking charge per physical piece (revised government rate, 2026).
#
# This constant used to be hand-copied in three places and they drifted:
# stock entry charged Rs. 75 while GET /config/tax-rates advertised 45 and the
# invoice footer printed "Rs. 45/- per piece". Same failure mode as
# GOLD_21K_FACTOR above. Keep this the only copy in the backend.
# The frontend mirrors it in frontend/src/features/stock/posAddons.js
# (HALLMARK_RATE_PER_PIECE) -- change both together.
HALLMARK_RATE_PER_PIECE: float = 75.0

# Exact decimal string, never a float literal, so Decimal("0.875") is exact.
GOLD_21K_FACTOR: Decimal = Decimal("0.875")

# Purity factors used as *fallbacks* when a saved rate for a purity is
# missing. 22K/20K come from saved rates in most flows; 18K/14K are
# standard karat fractions rounded to market convention. Kept here so the
# fallback table lives next to the 21K factor instead of being re-copied.
GOLD_PURITY_FALLBACK_FACTORS = {
    "18K": Decimal("0.75"),   # market convention (18/24 = 0.75 exact)
    "14K": Decimal("0.585"),  # market convention (14/24 = 0.5833 rounded)
    "20K": Decimal("0.89"),   # Navrang's saved 20K convention
}


def gold_21k_rate(rate_24k) -> Decimal:
    """Derive the 21K rate from a 24K rate.

    Accepts int/float/str/Decimal; converts via Decimal(str(value)) so no
    binary-float error creeps in. Returns an exact Decimal (unrounded);
    callers apply money_round() as appropriate for their output format.
    """
    from app.utils.money_utils import to_decimal

    if rate_24k is None:
        raise ValueError("rate_24k is required to derive the 21K rate")
    return to_decimal(rate_24k) * GOLD_21K_FACTOR


def gold_21k_rate_rounded(rate_24k) -> Decimal:
    """21K rate rounded to 2dp with the standard money rounding."""
    from app.utils.money_utils import money_round

    return money_round(gold_21k_rate(rate_24k))
