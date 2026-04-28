"""
Seller (shop) GST registration details — required for every e-invoice JSON.
Reads from environment variables with sensible defaults for Navrang Jewellers.
"""
import os


def get_seller_config() -> dict:
    """Return seller details for e-invoice JSON generation."""
    return {
        "gstin": os.getenv("SELLER_GSTIN", "24AAKFN2459A1ZK"),
        "legal_name": os.getenv("SELLER_LEGAL_NAME", "NAVRANG JEWELLERS"),
        "trade_name": os.getenv("SELLER_TRADE_NAME", "NAVRANG JEWELLERS"),
        "address_line1": os.getenv("SELLER_ADDRESS_1", "CHOWKSI BAZAR"),
        "address_line2": os.getenv("SELLER_ADDRESS_2", ""),
        "location": os.getenv("SELLER_LOCATION", "Junagadh"),
        "pincode": os.getenv("SELLER_PIN", "362001"),
        "state_code": os.getenv("SELLER_STATE_CODE", "24"),
        "state_name": os.getenv("SELLER_STATE_NAME", "Gujarat"),
        "phone": os.getenv("SELLER_PHONE", "9429420243"),
        "email": os.getenv("SELLER_EMAIL", ""),
    }
