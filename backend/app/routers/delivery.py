"""
Delivery Confirmation API Routes
Public endpoints for QR code-based delivery confirmation
No authentication required - accessed by suppliers/customers scanning QR codes
"""
from fastapi import APIRouter, HTTPException, Request, Depends
from fastapi.responses import HTMLResponse
from datetime import datetime
from app.utils.datetime_utils import get_ist_now_isoformat
import logging
import secrets
import io

# 🔒 SECURITY FIX: Import Limiter for rate limiting public delivery endpoints
# Using separate limiter instance with in-memory storage (simple, no shared state needed)
from slowapi import Limiter
from slowapi.util import get_remote_address

# Create dedicated limiter for delivery endpoints
# In-memory storage is acceptable here since:
# 1. These are public endpoints with low traffic (only when QR codes are scanned)
# 2. Rate limit reset on restart is acceptable for this use case
# 3. Avoids complexity of sharing the main app's limiter state
limiter = Limiter(key_func=get_remote_address)

from app import database
from app.services.cache_service import invalidate_cache
from app.dependencies import get_current_user

router = APIRouter()


def generate_delivery_token() -> str:
    """Generate a secure unique token for delivery confirmation"""
    return secrets.token_urlsafe(32)


async def get_voucher_by_token(voucher_type: str, token: str):
    """
    Get voucher details by delivery token.

    Args:
        voucher_type: 'settlement' or 'supplier_return'
        token: Delivery token

    Returns:
        Tuple of (voucher_data, collection_name)
    """
    if voucher_type == 'settlement':
        collection = database.db.settlements
        voucher = await collection.find_one({"delivery_token": token, "deleted_at": None})
    elif voucher_type == 'supplier_return':
        collection = database.db.supplier_returns
        voucher = await collection.find_one({"delivery_token": token, "deleted_at": None})
    else:
        return None, None

    return voucher, collection


@router.get("/delivery/{voucher_type}/{token}", response_class=HTMLResponse)
@limiter.limit("30/minute")  # 🔒 SECURITY FIX: Rate limit prevents scraping of delivery pages
async def delivery_confirmation_page(
    voucher_type: str,
    token: str,
    request: Request
):
    """
    Public page for delivery confirmation.
    Accessed by scanning QR code on voucher/parcel.
    No authentication required.
    """
    voucher, collection = await get_voucher_by_token(voucher_type, token)

    if not voucher:
        return HTMLResponse(content="""
        <!DOCTYPE html>
        <html>
        <head>
            <title>Invalid Link</title>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <style>
                body { font-family: Arial, sans-serif; max-width: 500px; margin: 50px auto; padding: 20px; text-align: center; }
                .error { color: #dc3545; }
            </style>
        </head>
        <body>
            <h1 class="error">Invalid or Expired Link</h1>
            <p>This delivery confirmation link is invalid or has expired.</p>
            <p>Please contact Navrang Jewellers if you believe this is an error.</p>
        </body>
        </html>
        """, status_code=404)

    # Check if already delivered
    if voucher.get('delivery_status') == 'delivered':
        delivered_at = voucher.get('delivered_at', 'Unknown')
        return HTMLResponse(content=f"""
        <!DOCTYPE html>
        <html>
        <head>
            <title>Already Delivered</title>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <style>
                body {{ font-family: Arial, sans-serif; max-width: 500px; margin: 50px auto; padding: 20px; text-align: center; }}
                .success {{ color: #28a745; }}
            </style>
        </head>
        <body>
            <h1 class="success">Already Confirmed</h1>
            <p>This delivery was already confirmed on: <strong>{delivered_at}</strong></p>
            <p>Thank you!</p>
        </body>
        </html>
        """)

    # Get display info based on voucher type
    if voucher_type == 'settlement':
        title = "Fine Metal / Settlement Delivery"
        recipient_name = voucher.get('supplier_name', 'Supplier')
        voucher_id = voucher.get('id', '')[-6:]
        amount_info = f"Amount: {voucher.get('amount', 0):.3f} grams fine metal"
        insurance_info = f"Insurance Value: Rs. {voucher.get('insurance_value', 0):,.2f}" if voucher.get('insurance_value') else ""
    else:  # supplier_return
        title = "Supplier Return Delivery"
        recipient_name = voucher.get('supplier_name', 'Supplier')
        voucher_id = voucher.get('id', '')[-6:]
        amount_info = f"Fine Metal Returned: {voucher.get('fine_metal_returned', 0):.3f} grams"
        insurance_info = f"Insurance Value: Rs. {voucher.get('insurance_value', 0):,.2f}"

    # Generate the confirmation page HTML
    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <title>Confirm Delivery - Navrang Jewellers</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
            * {{ box-sizing: border-box; }}
            body {{ font-family: Arial, sans-serif; max-width: 500px; margin: 20px auto; padding: 20px; }}
            .header {{ text-align: center; border-bottom: 2px solid #8B0000; padding-bottom: 15px; margin-bottom: 20px; }}
            .header h1 {{ color: #8B0000; margin: 0; font-size: 24px; }}
            .header p {{ color: #666; margin: 5px 0 0 0; }}
            .card {{ background: #f8f9fa; border-radius: 10px; padding: 20px; margin: 15px 0; }}
            .info-row {{ display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #ddd; }}
            .info-row:last-child {{ border-bottom: none; }}
            .label {{ color: #666; }}
            .value {{ font-weight: bold; }}
            .form-group {{ margin: 20px 0; }}
            .form-group label {{ display: block; margin-bottom: 5px; font-weight: bold; }}
            .form-group input {{ width: 100%; padding: 12px; border: 1px solid #ddd; border-radius: 5px; font-size: 16px; }}
            .btn {{ width: 100%; padding: 15px; background: #28a745; color: white; border: none; border-radius: 5px; font-size: 18px; cursor: pointer; }}
            .btn:hover {{ background: #218838; }}
            .btn:disabled {{ background: #ccc; cursor: not-allowed; }}
            .note {{ font-size: 12px; color: #666; text-align: center; margin-top: 15px; }}
        </style>
    </head>
    <body>
        <div class="header">
            <h1>NAVRANG JEWELLERS</h1>
            <p>Choksi Bazar, Junagadh | 9898235406 / 9429159819</p>
        </div>

        <h2 style="text-align: center; color: #8B0000;">{title}</h2>

        <div class="card">
            <div class="info-row">
                <span class="label">Voucher No:</span>
                <span class="value">{voucher_id.upper()}</span>
            </div>
            <div class="info-row">
                <span class="label">Recipient:</span>
                <span class="value">{recipient_name}</span>
            </div>
            <div class="info-row">
                <span class="label">{amount_info}</span>
            </div>
            {f'<div class="info-row"><span class="label">{insurance_info}</span></div>' if insurance_info else ''}
        </div>

        <form id="confirmForm" onsubmit="return confirmDelivery(event)">
            <div class="form-group">
                <label for="name">Your Name (Person Receiving):</label>
                <input type="text" id="name" name="name" required placeholder="Enter your full name">
            </div>
            <div class="form-group">
                <label for="phone">Mobile Number:</label>
                <input type="tel" id="phone" name="phone" required placeholder="10-digit mobile number" pattern="[0-9]{{10}}" maxlength="10">
            </div>
            <button type="submit" class="btn" id="submitBtn">CONFIRM DELIVERY</button>
        </form>

        <p class="note">By confirming, you acknowledge that you have received the parcel in good condition.</p>

        <script>
            async function confirmDelivery(e) {{
                e.preventDefault();
                const btn = document.getElementById('submitBtn');
                const name = document.getElementById('name').value;
                const phone = document.getElementById('phone').value;

                if (!name || !phone) {{
                    alert('Please fill in all fields');
                    return false;
                }}

                if (phone.length !== 10 || !/^[0-9]{{10}}$/.test(phone)) {{
                    alert('Please enter a valid 10-digit mobile number');
                    return false;
                }}

                btn.disabled = true;
                btn.textContent = 'Confirming...';

                try {{
                    const response = await fetch('/api/delivery/{voucher_type}/{token}/confirm', {{
                        method: 'POST',
                        headers: {{ 'Content-Type': 'application/json' }},
                        body: JSON.stringify({{ name: name, phone: phone }})
                    }});

                    const data = await response.json();

                    if (response.ok) {{
                        document.body.innerHTML = `
                            <div style="text-align: center; padding: 50px 20px;">
                                <h1 style="color: #28a745;">Delivery Confirmed!</h1>
                                <p>Thank you, <strong>${{name}}</strong></p>
                                <p>Delivery confirmed at: ${{new Date().toLocaleString('en-IN', {{ timeZone: 'Asia/Kolkata' }})}}</p>
                                <p style="margin-top: 20px; color: #666;">Navrang Jewellers has been notified.</p>
                            </div>
                        `;
                    }} else {{
                        throw new Error(data.detail || 'Confirmation failed');
                    }}
                }} catch (error) {{
                    alert('Error: ' + error.message);
                    btn.disabled = false;
                    btn.textContent = 'CONFIRM DELIVERY';
                }}

                return false;
            }}
        </script>
    </body>
    </html>
    """

    return HTMLResponse(content=html_content)


@router.post("/delivery/{voucher_type}/{token}/confirm")
@limiter.limit("10/minute")  # 🔒 SECURITY FIX: Rate limit prevents spam/brute force on public endpoint
async def confirm_delivery(
    voucher_type: str,
    token: str,
    request: Request
):
    """
    Confirm delivery (called from the public page).
    No authentication required - secured by unique token.
    """
    import json
    body = await request.json()
    name = body.get('name', '').strip()
    phone = body.get('phone', '').strip()

    if not name or not phone:
        raise HTTPException(status_code=400, detail="Name and phone are required")

    if len(phone) != 10 or not phone.isdigit():
        raise HTTPException(status_code=400, detail="Invalid phone number")

    voucher, collection = await get_voucher_by_token(voucher_type, token)

    if not voucher:
        raise HTTPException(status_code=404, detail="Invalid or expired delivery token")

    if voucher.get('delivery_status') == 'delivered':
        raise HTTPException(status_code=400, detail="Delivery already confirmed")

    # Update delivery status
    confirmed_by = f"{name} ({phone})"
    now = get_ist_now_isoformat()

    result = await collection.update_one(
        {"delivery_token": token, "delivery_status": {"$ne": "delivered"}},
        {"$set": {
            "delivery_status": "delivered",
            "delivered_at": now,
            "delivery_confirmed_by": confirmed_by
        }}
    )

    if result.modified_count == 0:
        raise HTTPException(status_code=409, detail="Delivery was already confirmed by someone else")

    # Invalidate cache
    if voucher_type == 'settlement':
        await invalidate_cache(f"ledger:supplier:{voucher.get('supplier_id')}")
        await invalidate_cache("ledger:*")
    else:
        await invalidate_cache(f"ledger:supplier:{voucher.get('supplier_id')}")
        await invalidate_cache("ledger:*")

    logging.info(f"Delivery confirmed for {voucher_type} {voucher.get('id', '')[-6:]} by {confirmed_by}")

    return {
        "success": True,
        "message": "Delivery confirmed successfully",
        "confirmed_at": now,
        "confirmed_by": confirmed_by
    }


@router.get("/api/delivery/status")
async def get_delivery_status(current_user: dict = Depends(get_current_user)):
    """
    Get delivery status for all pending vouchers.
    Requires authentication - for dashboard use.
    """
    from datetime import datetime, timedelta

    # Get pending settlements that have been generated (have delivery token)
    pending_settlements = await database.db.settlements.find(
        {"delivery_status": "pending", "deleted_at": None, "delivery_token": {"$ne": None}},
        {"id": 1, "supplier_name": 1, "settlement_date": 1, "amount": 1, "courier": 1, "delivery_status": 1, "voucher_generated_at": 1}
    ).sort("voucher_generated_at", -1).to_list(None)

    # Get pending supplier returns
    pending_returns = await database.db.supplier_returns.find(
        {"delivery_status": "pending", "deleted_at": None, "delivery_token": {"$ne": None}},
        {"id": 1, "supplier_name": 1, "return_date": 1, "fine_metal_returned": 1, "courier": 1, "delivery_status": 1, "voucher_generated_at": 1}
    ).sort("voucher_generated_at", -1).to_list(None)

    # Get recently delivered (last 7 days)
    seven_days_ago = (datetime.now() - timedelta(days=7)).isoformat()

    recent_deliveries_settlements = await database.db.settlements.find(
        {"delivery_status": "delivered", "deleted_at": None, "delivered_at": {"$gte": seven_days_ago}},
        {"id": 1, "supplier_name": 1, "delivered_at": 1, "delivery_confirmed_by": 1, "amount": 1}
    ).sort("delivered_at", -1).limit(20).to_list(None)

    recent_deliveries_returns = await database.db.supplier_returns.find(
        {"delivery_status": "delivered", "deleted_at": None, "delivered_at": {"$gte": seven_days_ago}},
        {"id": 1, "supplier_name": 1, "delivered_at": 1, "delivery_confirmed_by": 1, "fine_metal_returned": 1}
    ).sort("delivered_at", -1).limit(20).to_list(None)

    return {
        "pending": {
            "settlements": pending_settlements,
            "supplier_returns": pending_returns,
            "total": len(pending_settlements) + len(pending_returns)
        },
        "recently_delivered": {
            "settlements": recent_deliveries_settlements,
            "supplier_returns": recent_deliveries_returns
        }
    }
