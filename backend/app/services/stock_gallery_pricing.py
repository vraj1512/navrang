"""Customer-facing stock estimate calculations shared by gallery endpoints."""

from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from app.utils.gold_rates import GOLD_21K_FACTOR
from app.utils.money_utils import calculate_making_weight, money_round, to_decimal


GST_RATE = Decimal("0.03")
VALID_RULE_TYPES = {"item", "Fixed", "/g", "%"}


def rate_for_purity(rate_doc: Optional[dict], purity: str) -> Optional[Decimal]:
    if not rate_doc:
        return None
    normalized = str(purity or "22K").upper().replace(" ", "").replace("KT", "K")
    field_map = {
        "24": "rate_24k", "24K": "rate_24k", "999": "rate_24k",
        "22": "rate_22k", "22K": "rate_22k", "916": "rate_22k",
        "21": "derived_21k", "21K": "derived_21k", "875": "derived_21k", "87.5": "derived_21k",
        "20": "rate_20k", "20K": "rate_20k", "833": "rate_20k",
        "18": "rate_18k", "18K": "rate_18k", "750": "rate_18k",
        "14": "rate_14k", "14K": "rate_14k", "585": "rate_14k",
        "24KBAR": "rate_24k", "24KCOIN": "rate_24k",
    }
    field = field_map.get(normalized)
    if not field:
        try:
            purity_percent = Decimal(normalized.rstrip("%"))
        except Exception:
            return None
        if purity_percent > 100:
            purity_percent /= Decimal("10")
        if purity_percent == Decimal("87.5"):
            field = "derived_21k"
        elif purity_percent >= Decimal("99"):
            field = "rate_24k"
        elif purity_percent >= Decimal("90"):
            field = "rate_22k"
        elif purity_percent >= Decimal("82"):
            field = "rate_20k"
        elif purity_percent >= Decimal("70"):
            field = "rate_18k"
        elif purity_percent >= Decimal("55"):
            field = "rate_14k"
        else:
            return None
    value = (
        money_round(to_decimal(rate_doc["rate_24k"]) * GOLD_21K_FACTOR)
        if field == "derived_21k" and rate_doc.get("rate_24k") is not None
        else rate_doc.get(field)
    )
    if value is None and field == "rate_20k" and rate_doc.get("rate_24k") is not None:
        value = to_decimal(rate_doc["rate_24k"]) * Decimal("0.89")
    elif value is None and field == "rate_18k" and rate_doc.get("rate_24k") is not None:
        value = to_decimal(rate_doc["rate_24k"]) * Decimal("0.75")
    elif value is None and field == "rate_14k" and rate_doc.get("rate_24k") is not None:
        value = to_decimal(rate_doc["rate_24k"]) * Decimal("0.585")
    if value is None:
        return None
    result = to_decimal(value)
    return result if result > 0 else None


def choose_making_rule(item: dict, pricing_snapshot: Optional[dict]) -> dict:
    snapshot = pricing_snapshot or {}
    tag_number = item.get("tag_number")
    category = str(item.get("category") or "").strip().upper()
    purity = str(item.get("purity") or "").strip().upper()
    matches = []
    for rule in snapshot.get("rules") or []:
        rule_tags = set(rule.get("tag_numbers") or [])
        rule_category = str(rule.get("category") or "").strip().upper()
        rule_purity = str(rule.get("purity") or "").strip().upper()
        if rule_tags and tag_number not in rule_tags:
            continue
        if rule_category and rule_category != category:
            continue
        if rule_purity and rule_purity != purity:
            continue
        specificity = (4 if rule_tags else 0) + int(bool(rule_category)) + int(bool(rule_purity))
        matches.append((specificity, rule))
    if matches:
        return max(matches, key=lambda pair: pair[0])[1]
    return snapshot.get("default_rule") or {"charge_type": "item", "rate": 0}


def item_addons_total(item: dict) -> Decimal:
    addons = item.get("addons") or []
    if addons:
        return sum((to_decimal(addon.get("amount") or 0) for addon in addons), Decimal("0"))
    return sum((to_decimal(item.get(field) or 0) for field in (
        "diamond_charges", "rhodium_charges", "hallmark_charges", "other_charges"
    )), Decimal("0"))


def _item_making(item: dict, gold_value: Decimal, net_weight: Decimal) -> tuple[Decimal, str]:
    charge_type = item.get("making_charge_type") or "Fixed"
    rate = to_decimal(item.get("making_charge_rate") or item.get("making_charges") or 0)
    return _making_from_rule(charge_type, rate, gold_value, net_weight), "item"


def _making_from_rule(charge_type: str, rate: Decimal, gold_value: Decimal, net_weight: Decimal) -> Decimal:
    if charge_type == "Fixed":
        return rate
    if charge_type == "/g":
        return rate * calculate_making_weight(net_weight)
    if charge_type == "%":
        return gold_value * rate / Decimal("100")
    return Decimal("0")


def round_public_estimate(value: Decimal, round_to: int) -> Decimal:
    step = Decimal(str(max(1, round_to)))
    return (value / step).quantize(Decimal("1"), rounding=ROUND_HALF_UP) * step


def calculate_stock_estimate(
    item: dict,
    rate_doc: Optional[dict],
    pricing_snapshot: Optional[dict],
    *,
    round_to: int = 100,
    include_breakdown: bool = False,
) -> Optional[dict]:
    rate = rate_for_purity(rate_doc, item.get("purity") or "22K")
    if rate is None:
        return None
    net_weight = to_decimal(item.get("net_weight_grams") or 0)
    if net_weight <= 0:
        return None

    gold_value = money_round(net_weight * rate)
    rule = choose_making_rule(item, pricing_snapshot)
    charge_type = rule.get("charge_type") or "item"
    if charge_type not in VALID_RULE_TYPES:
        charge_type = "item"
    if charge_type == "item":
        making, source = _item_making(item, gold_value, net_weight)
    else:
        making = _making_from_rule(
            charge_type,
            to_decimal(rule.get("rate") or 0),
            gold_value,
            net_weight,
        )
        source = "rate_card"
    making = money_round(making)
    addons = money_round(item_addons_total(item))
    pre_tax = money_round(gold_value + making + addons)
    gst = money_round(pre_tax * GST_RATE)
    exact_total = money_round(pre_tax + gst)
    public_total = round_public_estimate(exact_total, round_to)

    result = {
        "estimated_total": float(public_total),
        "exact_total": float(exact_total),
        "rate_per_gram": float(money_round(rate)),
        "making_source": source,
        "includes_gst": True,
        "rounded_to": max(1, round_to),
    }
    if include_breakdown:
        result["breakdown"] = {
            "gold_value": float(gold_value),
            "making": float(making),
            "addons": float(addons),
            "gst": float(gst),
        }
    return result


def snapshot_profile(profile: Optional[dict]) -> dict:
    if not profile:
        return {
            "profile_id": None,
            "name": "Use item making charges",
            "default_rule": {"charge_type": "item", "rate": 0},
            "rules": [],
        }
    return {
        "profile_id": profile.get("id"),
        "name": profile.get("name") or "Gallery rate card",
        "effective_date": profile.get("effective_date"),
        "default_rule": profile.get("default_rule") or {"charge_type": "item", "rate": 0},
        "rules": profile.get("rules") or [],
    }
