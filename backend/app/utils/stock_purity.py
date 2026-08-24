"""Canonical jewellery purity presets shared by stock import validation."""

from typing import Optional


POS_STOCK_PURITY_PRESETS = (
    {
        "supplier_purity": 92.0,
        "purity": "22K",
        "touch": "916",
        "aliases": {"92", "91.6", "916", "22", "22K"},
    },
    {
        "supplier_purity": 87.5,
        "purity": "21K",
        "touch": "875",
        "aliases": {"87.5", "875", "21", "21K"},
    },
    {
        "supplier_purity": 84.0,
        "purity": "20K",
        "touch": "833",
        "aliases": {"84", "83.3", "833", "20", "20K"},
    },
    {
        "supplier_purity": 75.0,
        "purity": "18K",
        "touch": "750",
        "aliases": {"75", "75.3", "75.5", "750", "18", "18K"},
    },
    {
        "supplier_purity": 58.5,
        "purity": "14K",
        "touch": "585",
        "aliases": {"58.5", "585", "14", "14K"},
    },
)


def _purity_token(value: object) -> str:
    text = str(value or "").strip().upper().replace(" ", "")
    if not text:
        return ""
    if text.endswith("K"):
        try:
            return f"{float(text[:-1]):g}K"
        except ValueError:
            return text
    try:
        return f"{float(text):g}"
    except ValueError:
        return text


def canonical_pos_stock_purity(*values: object) -> Optional[dict]:
    """Return the first POS-supported preset represented by legacy values.

    Values should be supplied from the most authoritative field to the least,
    normally supplier purity, touch, then jewellery purity.
    """
    for value in values:
        token = _purity_token(value)
        if not token:
            continue
        for preset in POS_STOCK_PURITY_PRESETS:
            if token in preset["aliases"]:
                return {
                    "supplier_purity": preset["supplier_purity"],
                    "purity": preset["purity"],
                    "touch": preset["touch"],
                }
    return None


def canonical_import_pos_stock_purity(item: dict) -> Optional[dict]:
    """Resolve a staging row without trusting its legacy default purity.

    The old converter filled supplier_purity with 92 when it could not map the
    source. In those rows touch is blank and purity still contains the real
    legacy value, so that value must win or require manual review.
    """
    touch = _purity_token(item.get("touch"))
    if touch:
        return canonical_pos_stock_purity(touch)
    purity = _purity_token(item.get("purity"))
    if purity:
        return canonical_pos_stock_purity(purity)
    return canonical_pos_stock_purity(item.get("supplier_purity"))


def huid_touch_for_stock(touch: object) -> str:
    """Map commercial stock touch to a government-supported HUID purity."""
    token = _purity_token(touch)
    return "833" if token == "875" else token


def pos_stock_purity_values_agree(*values: object) -> bool:
    """Return whether every supplied legacy value points to one POS preset."""
    matched_indexes = set()
    for value in values:
        token = _purity_token(value)
        if not token:
            continue
        matched_index = next(
            (index for index, preset in enumerate(POS_STOCK_PURITY_PRESETS) if token in preset["aliases"]),
            None,
        )
        if matched_index is None:
            return False
        matched_indexes.add(matched_index)
    return len(matched_indexes) == 1
