"""
🔒 P1 FIX: Money Calculation Utilities using Decimal for Precision

WHY DECIMAL:
- float: 0.1 + 0.2 = 0.30000000000004 ❌
- Decimal: 0.1 + 0.2 = 0.3 ✅

USAGE:
    from app.utils.money_utils import money_round, calculate_making_weight
    
    # Gold calculation
    gold_value = money_round(Decimal('8.610') * Decimal('7200'))
    # Result: Decimal('61992.00') - Exact, no floating point error!
    
    # Making charges with custom rounding
    making_weight = calculate_making_weight(Decimal('5.25'))
    # Result: Decimal('5.5') - Rounds .25 up to .5
"""

from decimal import Decimal, ROUND_HALF_UP, ROUND_UP, ROUND_DOWN
from typing import Union


def to_decimal(value: Union[int, float, str, Decimal]) -> Decimal:
    """
    Convert any numeric value to Decimal safely
    
    Args:
        value: int, float, str, or Decimal
        
    Returns:
        Decimal value
        
    Examples:
        to_decimal(7200) → Decimal('7200')
        to_decimal('8.610') → Decimal('8.610')
        to_decimal(7200.50) → Decimal('7200.50')
    """
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def money_round(value: Union[Decimal, float, int, str]) -> Decimal:
    """
    🔒 P1 FIX: Standard rounding for all financial calculations
    
    Always rounds to 2 decimal places using ROUND_HALF_UP (banker's rounding)
    
    Args:
        value: Amount to round
        
    Returns:
        Decimal rounded to 2 decimal places
        
    Examples:
        money_round(61992.00000001) → Decimal('61992.00')
        money_round('7318.499') → Decimal('7318.50')
        money_round(100.125) → Decimal('100.13')
    """
    decimal_value = to_decimal(value)
    return decimal_value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def calculate_making_weight(actual_weight: Union[Decimal, float, str]) -> Decimal:
    """
    ✨ CUSTOM FEATURE: Calculate billable weight for making charges
    
    RULES:
    1. Exact whole numbers (5.00, 4.00) → Use exact weight
    2. Decimal 0.01-0.49 → Round UP to 0.5
       Example: 5.25g → charge for 5.5g
    3. Decimal 0.51-0.99 → Round UP to next whole number
       Example: 1.80g → charge for 2.0g
    4. Exactly 0.50 → Keep as 0.5
    
    Args:
        actual_weight: Actual weight of jewelry in grams
        
    Returns:
        Billable weight for making charges
        
    Examples:
        calculate_making_weight('5.00') → Decimal('5.0')   (exact)
        calculate_making_weight('5.25') → Decimal('5.5')   (0.25 rounds to 0.5)
        calculate_making_weight('5.49') → Decimal('5.5')   (0.49 rounds to 0.5)
        calculate_making_weight('5.50') → Decimal('5.5')   (keep 0.5)
        calculate_making_weight('5.51') → Decimal('6.0')   (0.51 rounds to 1.0)
        calculate_making_weight('1.80') → Decimal('2.0')   (0.80 rounds to 1.0)
        calculate_making_weight('4.00') → Decimal('4.0')   (exact)
    """
    weight = to_decimal(actual_weight)
    
    # Split into whole and decimal parts
    whole_part = weight.to_integral_value(rounding=ROUND_DOWN)
    decimal_part = weight - whole_part
    
    # Rule 1: Exact whole numbers
    if decimal_part == Decimal('0'):
        return weight
    
    # Rule 2: 0.01 - 0.49 → Round to 0.5
    if Decimal('0.01') <= decimal_part <= Decimal('0.49'):
        return whole_part + Decimal('0.5')
    
    # Rule 3: 0.50 → Keep as 0.5
    if decimal_part == Decimal('0.50'):
        return whole_part + Decimal('0.5')
    
    # Rule 4: 0.51 - 0.99 → Round up to next whole number
    if Decimal('0.51') <= decimal_part <= Decimal('0.99'):
        return whole_part + Decimal('1')
    
    # Fallback (shouldn't reach here)
    return weight


def calculate_order_totals(
    weight_grams: Union[Decimal, float, str],
    gold_rate_per_gram: Union[Decimal, float, str],
    making_rate_per_gram: Union[Decimal, float, str] = 0,
    making_charges_fixed: Union[Decimal, float, str] = 0,
    stone_charges: Union[Decimal, float, str] = 0,
    hallmark_charges: Union[Decimal, float, str] = 0,
    other_charges: Union[Decimal, float, str] = 0
) -> dict:
    """
    🔒 P1 FIX: Calculate order item totals using Decimal precision
    
    Args:
        weight_grams: Actual weight of jewelry
        gold_rate_per_gram: Gold rate (locked at order time)
        making_rate_per_gram: Making charges per gram (uses billable weight)
        making_charges_fixed: Fixed making charges (alternative to per-gram)
        stone_charges: Stone/diamond charges
        hallmark_charges: Hallmarking charges
        other_charges: Any other charges
        
    Returns:
        dict with all calculated values as Decimal
        
    Example:
        >>> calculate_order_totals(
        ...     weight_grams='5.25',
        ...     gold_rate_per_gram='7200',
        ...     making_rate_per_gram='850'
        ... )
        {
            'actual_weight': Decimal('5.25'),
            'billable_making_weight': Decimal('5.5'),
            'gold_value': Decimal('37800.00'),      # 5.25 × 7200
            'making_charges': Decimal('4675.00'),   # 5.5 × 850
            'stone_charges': Decimal('0.00'),
            'hallmark_charges': Decimal('0.00'),
            'other_charges': Decimal('0.00'),
            'subtotal': Decimal('42475.00'),
            'total': Decimal('42475.00')
        }
    """
    # Convert all inputs to Decimal
    weight = to_decimal(weight_grams)
    gold_rate = to_decimal(gold_rate_per_gram)
    making_per_gram = to_decimal(making_rate_per_gram)
    making_fixed = to_decimal(making_charges_fixed)
    stones = to_decimal(stone_charges)
    hallmark = to_decimal(hallmark_charges)
    other = to_decimal(other_charges)
    
    # Calculate billable weight for making charges
    billable_weight = calculate_making_weight(weight)
    
    # Gold value (always uses actual weight)
    gold_value = money_round(weight * gold_rate)
    
    # Making charges (uses billable weight OR fixed)
    if making_per_gram > 0:
        making_charges = money_round(billable_weight * making_per_gram)
    else:
        making_charges = money_round(making_fixed)
    
    # Other charges (already fixed amounts)
    stone_charges_total = money_round(stones)
    hallmark_charges_total = money_round(hallmark)
    other_charges_total = money_round(other)
    
    # Subtotal (before discount)
    subtotal = money_round(
        gold_value + making_charges + stone_charges_total + 
        hallmark_charges_total + other_charges_total
    )
    
    return {
        'actual_weight': weight,
        'billable_making_weight': billable_weight,
        'gold_value': gold_value,
        'making_charges': making_charges,
        'stone_charges': stone_charges_total,
        'hallmark_charges': hallmark_charges_total,
        'other_charges': other_charges_total,
        'subtotal': subtotal,
        'total': subtotal  # Can apply discount later
    }


def apply_discount(
    subtotal: Union[Decimal, float, str],
    discount_percent: Union[Decimal, float, str] = 0,
    discount_amount: Union[Decimal, float, str] = 0
) -> dict:
    """
    Apply discount to subtotal
    
    Args:
        subtotal: Subtotal before discount
        discount_percent: Discount percentage (0-100)
        discount_amount: Fixed discount amount (overrides percent)
        
    Returns:
        dict with discount and final total
        
    Example:
        >>> apply_discount('100000', discount_percent='5')
        {
            'subtotal': Decimal('100000.00'),
            'discount_amount': Decimal('5000.00'),
            'discount_percent': Decimal('5'),
            'grand_total': Decimal('95000.00')
        }
    """
    subtotal_dec = to_decimal(subtotal)
    discount_pct = to_decimal(discount_percent)
    discount_amt = to_decimal(discount_amount)
    
    # Use fixed discount if provided, otherwise calculate from percentage
    if discount_amt > 0:
        final_discount = money_round(discount_amt)
        actual_percent = money_round((discount_amt / subtotal_dec) * 100) if subtotal_dec > 0 else Decimal('0')
    elif discount_pct > 0:
        final_discount = money_round((subtotal_dec * discount_pct) / 100)
        actual_percent = discount_pct
    else:
        final_discount = Decimal('0')
        actual_percent = Decimal('0')
    
    grand_total = money_round(subtotal_dec - final_discount)
    
    return {
        'subtotal': subtotal_dec,
        'discount_amount': final_discount,
        'discount_percent': actual_percent,
        'grand_total': grand_total
    }
