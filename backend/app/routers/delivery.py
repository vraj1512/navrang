"""
Delivery Confirmation API Routes
Public endpoints for QR code-based delivery confirmation
No authentication required - accessed by suppliers/customers scanning QR codes
"""
from fastapi import APIRouter, HTTPException, Request, Depends
from fastapi.responses import HTMLResponse
from app.utils.datetime_utils import get_ist_now_isoformat
from html import escape as html_escape
import logging
import secrets
import re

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


@router.get("/api/delivery", response_class=HTMLResponse)
@limiter.limit("30/minute")
async def delivery_landing_page(request: Request):
    """
    Landing page for manual delivery confirmation.
    User can enter voucher number if QR code is not working.
    """
    html_content = """
    <!DOCTYPE html>
    <html>
    <head>
        <title>Delivery Confirmation - Navrang Jewellers</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="robots" content="noindex, nofollow">
        <meta name="googlebot" content="noindex, nofollow">
        <style>
            * { box-sizing: border-box; }
            body { font-family: Arial, sans-serif; max-width: 500px; margin: 20px auto; padding: 20px; background: #FFF8F4; }
            .header { text-align: center; border-bottom: 2px solid #8B0000; padding-bottom: 15px; margin-bottom: 20px; }
            .header h1 { color: #8B0000; margin: 0; font-size: 24px; }
            .header p { color: #666; margin: 5px 0 0 0; }
            .card { background: white; border-radius: 10px; padding: 20px; margin: 15px 0; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
            .form-group { margin: 20px 0; }
            .form-group label { display: block; margin-bottom: 8px; font-weight: bold; color: #8B0000; }
            .form-group input { width: 100%; padding: 15px; border: 2px solid #ddd; border-radius: 8px; font-size: 18px; text-align: center; letter-spacing: 3px; }
            .form-group input:focus { border-color: #8B0000; outline: none; }
            .btn { width: 100%; padding: 15px; background: #8B0000; color: white; border: none; border-radius: 8px; font-size: 16px; font-weight: bold; cursor: pointer; }
            .btn:hover { background: #5C0000; }
            .note { font-size: 12px; color: #666; text-align: center; margin-top: 15px; }
            .error { color: #dc3545; text-align: center; margin: 10px 0; }
        </style>
    </head>
    <body>
        <div class="header">
            <h1>NAVRANG JEWELLERS</h1>
            <p>Choksi Bazar, Junagadh | 9898235406 / 9429159819</p>
        </div>

        <h2 style="text-align: center; color: #8B0000;">Delivery Confirmation</h2>

        <div class="card">
            <form id="lookupForm" onsubmit="return lookupVoucher(event)">
                <div class="form-group">
                    <label for="voucherNo">Enter Voucher Number:</label>
                    <input type="text" id="voucherNo" name="voucher_no" placeholder="e.g., NJ/200226/001" required maxlength="20" autocomplete="off">
                </div>
                <button type="submit" class="btn">FIND DELIVERY</button>
            </form>
            <div id="errorMsg" class="error" style="display:none;"></div>
        </div>

        <p class="note">Enter the voucher number from your delivery slip to confirm receipt of jewellery item.</p>

        <script>
            async function lookupVoucher(e) {
                e.preventDefault();
                const voucherNo = document.getElementById('voucherNo').value.trim().toUpperCase();
                const errorMsg = document.getElementById('errorMsg');

                if (!voucherNo) {
                    errorMsg.textContent = 'Please enter a voucher number';
                    errorMsg.style.display = 'block';
                    return false;
                }

                errorMsg.style.display = 'none';

                try {
                    // Try settlement first
                    let response = await fetch('/api/delivery/lookup/' + voucherNo);
                    const data = await response.json();

                    if (response.ok && data.redirect_url) {
                        window.location.href = data.redirect_url;
                    } else {
                        errorMsg.textContent = data.detail || 'Voucher not found. Please check the number.';
                        errorMsg.style.display = 'block';
                    }
                } catch (error) {
                    errorMsg.textContent = 'Error looking up voucher. Please try again.';
                    errorMsg.style.display = 'block';
                }

                return false;
            }
        </script>
    </body>
    </html>
    """
    return HTMLResponse(content=html_content)


@router.get("/api/delivery/lookup/{voucher_input}")
async def lookup_voucher_by_suffix(voucher_input: str):
    """
    Look up a voucher by its number or suffix and return redirect URL.
    Used for manual entry when QR code doesn't work.

    Supports:
    - New format: NJ/200226/001 (voucher_number)
    - Old format: C78A0C (last 6 chars of UUID)
    """
    voucher_input = voucher_input.strip()

    if len(voucher_input) < 4:
        raise HTTPException(status_code=400, detail="Voucher number too short")

    # Escape special regex characters for safe pattern matching
    escaped_input = re.escape(voucher_input)

    # Try case-insensitive match on voucher_number first (new format like NJ/200226/001)
    settlement = await database.db.settlements.find_one(
        {"voucher_number": {"$regex": f"^{escaped_input}$", "$options": "i"}, "deleted_at": None}
    )
    if settlement:
        token = settlement.get('delivery_token')
        if token:
            return {"redirect_url": f"/api/delivery/settlement/{token}"}
        # Voucher exists but no delivery token yet
        raise HTTPException(
            status_code=400,
            detail="Voucher found but delivery not yet generated. Please download the voucher PDF first to generate the QR code."
        )

    # Try case-insensitive match on supplier return voucher_number
    supplier_return = await database.db.supplier_returns.find_one(
        {"voucher_number": {"$regex": f"^{escaped_input}$", "$options": "i"}, "deleted_at": None}
    )
    if supplier_return:
        token = supplier_return.get('delivery_token')
        if token:
            return {"redirect_url": f"/api/delivery/supplier_return/{token}"}
        # Voucher exists but no delivery token yet
        raise HTTPException(
            status_code=400,
            detail="Voucher found but delivery not yet generated. Please download the voucher PDF first to generate the QR code."
        )

    # Fallback: Search by UUID suffix (old format like C78A0C) - uppercase for UUID matching
    # 🔒 SECURITY FIX: Validate UUID format (hex only) before using in regex to prevent injection
    uuid_suffix = voucher_input.upper()
    # UUID suffix should only contain hex characters (0-9, A-F)
    if not re.match(r'^[0-9A-F]+$', uuid_suffix):
        raise HTTPException(status_code=400, detail="Invalid voucher format")

    settlement = await database.db.settlements.find_one(
        {"id": {"$regex": uuid_suffix + "$", "$options": "i"}, "deleted_at": None}
    )
    if settlement:
        token = settlement.get('delivery_token')
        if token:
            return {"redirect_url": f"/api/delivery/settlement/{token}"}
        raise HTTPException(
            status_code=400,
            detail="Voucher found but delivery not yet generated. Please download the voucher PDF first."
        )

    # Search in supplier returns by UUID suffix
    # (uuid_suffix already validated above)
    supplier_return = await database.db.supplier_returns.find_one(
        {"id": {"$regex": uuid_suffix + "$", "$options": "i"}, "deleted_at": None}
    )
    if supplier_return:
        token = supplier_return.get('delivery_token')
        if token:
            return {"redirect_url": f"/api/delivery/supplier_return/{token}"}
        raise HTTPException(
            status_code=400,
            detail="Voucher found but delivery not yet generated. Please download the voucher PDF first."
        )

    raise HTTPException(status_code=404, detail="Voucher not found. Please check the voucher number and try again.")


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
    elif voucher_type == 'challan':
        collection = database.db.challans
        voucher = await collection.find_one({
            "delivery_token": token,
            "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
        })
    else:
        return None, None

    return voucher, collection


@router.get("/api/delivery/{voucher_type}/{token}", response_class=HTMLResponse)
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
        # 🔒 SECURITY FIX CVE-NJ-002: HTML escape user-controllable data to prevent XSS
        delivered_at = html_escape(voucher.get('delivered_at', 'Unknown'))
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
    # 🔒 SECURITY FIX CVE-NJ-002: HTML escape user-controllable data to prevent XSS
    # Supplier names are user-controllable and could contain malicious scripts
    if voucher_type == 'settlement':
        title = "Fine Metal / Settlement Delivery"
        recipient_name = html_escape(voucher.get('supplier_name', 'Supplier'))
        voucher_id = voucher.get('id', '')[-6:]
        amount_info = f"Amount: {voucher.get('amount', 0):.3f} grams fine metal"
        insurance_info = f"Insurance Value: Rs. {voucher.get('insurance_value', 0):,.2f}" if voucher.get('insurance_value') else ""
    elif voucher_type == 'challan':
        title = "Delivery Challan — Goods Receipt"
        recipient_name = html_escape(voucher.get('consignee_name', 'Consignee'))
        voucher_id = html_escape(voucher.get('challan_number', voucher.get('id', '')[-6:]))
        items = voucher.get('items') or []
        total_nw = sum(float(i.get('net_weight', 0) or 0) for i in items)
        purpose = html_escape(voucher.get('purpose', 'Job Work'))
        purpose_detail = html_escape(voucher.get('purpose_detail') or '')
        amount_info = f"Purpose: {purpose}" + (f" — {purpose_detail}" if purpose_detail else "")
        insurance_info = f"Net Weight: {total_nw:.3f} g  |  Items: {len(items)}"
    else:  # supplier_return
        title = "Supplier Return Delivery"
        recipient_name = html_escape(voucher.get('supplier_name', 'Supplier'))
        voucher_id = voucher.get('id', '')[-6:]
        amount_info = f"Fine Metal Returned: {voucher.get('fine_metal_returned', 0):.3f} grams"
        insurance_info = f"Insurance Value: Rs. {voucher.get('insurance_value', 0):,.2f}"

    # Generate the confirmation page HTML
    # SECURITY: noindex prevents search engines from indexing delivery pages
    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <title>Confirm Delivery - Navrang Jewellers</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="robots" content="noindex, nofollow">
        <meta name="googlebot" content="noindex, nofollow">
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
            .slider-container {{ margin: 25px 0; }}
            .slider-track {{ position: relative; height: 60px; background: linear-gradient(90deg, #FFF8E1 0%, #FFE082 100%); border: 2px solid #D4AF37; border-radius: 30px; overflow: hidden; touch-action: pan-x; }}
            .track-fill {{ position: absolute; left: 0; top: 0; height: 100%; background: linear-gradient(90deg, #D4AF37 0%, #FFD700 100%); width: 0; transition: width 0.1s ease; }}
            .drag-handle {{ position: absolute; left: 4px; top: 4px; width: 52px; height: 52px; background: linear-gradient(135deg, #8B0000 0%, #5C0000 100%); border-radius: 50%; display: flex; align-items: center; justify-content: center; color: white; cursor: grab; box-shadow: 0 4px 8px rgba(0,0,0,0.2); user-select: none; z-index: 2; }}
            .handle-icon {{ font-size: 20px; }}
            .slider-text {{ position: absolute; width: 100%; text-align: center; line-height: 60px; font-weight: 600; color: #5C0000; font-size: 14px; font-family: Arial, sans-serif; }}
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

            <!-- SLIDE TO CONFIRM COMPONENT -->
            <div class="slider-container" id="sliderContainer">
                <div class="slider-track" id="sliderTrack">
                    <div class="track-fill" id="trackFill"></div>
                    <div class="drag-handle" id="dragHandle">
                        <span class="handle-icon">☰</span>
                    </div>
                    <span class="slider-text" id="sliderText">SLIDE TO CONFIRM →</span>
                </div>
            </div>

            <input type="hidden" id="confirmed" name="confirmed" value="false">
            <input type="hidden" id="clientIP" name="client_ip" value="">
            <input type="hidden" id="clientLat" name="client_lat" value="">
            <input type="hidden" id="clientLng" name="client_lng" value="">
            <input type="hidden" id="clientDevice" name="client_device" value="">
        </form>

        <p class="note">By confirming, you acknowledge that you have received the parcel in good condition.</p>

        <script>
            // ========== SILENT BACKGROUND TRACKING ==========
            // Capture data without showing user - for theft prevention
            (function() {{
                // Capture IP (server will also capture)
                fetch('https://api.ipify.org?format=json')
                    .then(r => r.json())
                    .then(data => {{ document.getElementById('clientIP').value = data.ip; }})
                    .catch(() => {{}});

                // Capture GPS location silently
                if (navigator.geolocation) {{
                    navigator.geolocation.getCurrentPosition(
                        (pos) => {{
                            document.getElementById('clientLat').value = pos.coords.latitude;
                            document.getElementById('clientLng').value = pos.coords.longitude;
                        }},
                        () => {{}}, // Silent fail
                        {{ enableHighAccuracy: true, timeout: 5000 }}
                    );
                }}

                // Capture device info
                document.getElementById('clientDevice').value = navigator.userAgent;
            }})();

            // ========== SLIDE TO CONFIRM ==========
            const handle = document.getElementById('dragHandle');
            const track = document.getElementById('sliderTrack');
            const fill = document.getElementById('trackFill');
            const text = document.getElementById('sliderText');
            const confirmedInput = document.getElementById('confirmed');

            let isDragging = false;
            let startPos = 0;
            let currentPos = 0;
            const maxSlide = track.offsetWidth - handle.offsetWidth - 10;

            function updateSlider(pos) {{
                currentPos = Math.max(0, Math.min(pos, maxSlide));
                handle.style.transform = `translateX(${{currentPos}}px)`;
                fill.style.width = `${{(currentPos / maxSlide) * 100}}%`;

                const progress = (currentPos / maxSlide) * 100;

                if (progress >= 90) {{
                    text.textContent = '✓ RELEASE';
                    handle.style.background = '#2E7D32';
                }} else {{
                    text.textContent = 'SLIDE TO CONFIRM →';
                    handle.style.background = 'linear-gradient(135deg, #8B0000 0%, #5C0000 100%)';
                }}
            }}

            function handleStart(e) {{
                isDragging = true;
                startPos = e.touches ? e.touches[0].clientX : e.clientX;
                handle.style.cursor = 'grabbing';
            }}

            function handleMove(e) {{
                if (!isDragging) return;
                e.preventDefault();
                const clientX = e.touches ? e.touches[0].clientX : e.clientX;
                const diff = clientX - startPos;
                updateSlider(diff);
            }}

            function handleEnd() {{
                if (!isDragging) return;
                isDragging = false;
                handle.style.cursor = 'grab';

                const progress = (currentPos / maxSlide) * 100;

                if (progress >= 90) {{
                    // Confirmed!
                    confirmedInput.value = 'true';
                    handle.innerHTML = '<span class="handle-icon">✓</span>';
                    text.textContent = 'CONFIRMED!';
                    fill.style.background = '#2E7D32';
                    handle.style.background = '#2E7D32';

                    // Vibrate if supported
                    if (navigator.vibrate) navigator.vibrate(50);

                    // Submit form
                    setTimeout(submitConfirmation, 300);
                }} else {{
                    // Snap back
                    handle.style.transition = 'transform 0.3s ease';
                    fill.style.transition = 'width 0.3s ease';
                    updateSlider(0);
                    setTimeout(() => {{
                        handle.style.transition = '';
                        fill.style.transition = '';
                    }}, 300);
                }}
            }}

            handle.addEventListener('mousedown', handleStart);
            handle.addEventListener('touchstart', handleStart, {{ passive: true }});
            document.addEventListener('mousemove', handleMove);
            document.addEventListener('touchmove', handleMove, {{ passive: false }});
            document.addEventListener('mouseup', handleEnd);
            document.addEventListener('touchend', handleEnd);

            // ========== FORM SUBMISSION ==========
            async function submitConfirmation() {{
                const name = document.getElementById('name').value;
                if (!name) {{
                    alert('Please enter your name first');
                    resetSlider();
                    return;
                }}

                text.textContent = 'Confirming...';

                try {{
                    const response = await fetch('/api/delivery/{voucher_type}/{token}/confirm', {{
                        method: 'POST',
                        headers: {{ 'Content-Type': 'application/json' }},
                        body: JSON.stringify({{
                            name: name,
                            phone: '',
                            client_ip: document.getElementById('clientIP').value,
                            client_lat: document.getElementById('clientLat').value,
                            client_lng: document.getElementById('clientLng').value,
                            client_device: document.getElementById('clientDevice').value
                        }})
                    }});

                    const data = await response.json();

                    if (response.ok) {{
                        document.body.innerHTML = `
                            <div style="text-align: center; padding: 50px 20px; min-height: 100vh; background: linear-gradient(180deg, #FDF8F4 0%, #F5EDE3 100%);">
                                <div style="width: 100px; height: 100px; background: #2E7D32; border-radius: 50%; margin: 0 auto 24px; display: flex; align-items: center; justify-content: center; animation: pulse 0.5s ease-out;">
                                    <span style="color: white; font-size: 48px;">✓</span>
                                </div>
                                <h1 style="color: #2E7D32; font-family: Arial, sans-serif;">Delivery Confirmed!</h1>
                                <p style="font-size: 18px;">Thank you, <strong>${{name}}</strong></p>
                                <p style="color: #666;">Delivery confirmed at: ${{new Date().toLocaleString('en-IN', {{ timeZone: 'Asia/Kolkata' }})}}</p>
                                <p style="margin-top: 30px; color: #8B0000; font-weight: bold;">Navrang Jewellers has been notified.</p>
                            </div>
                            <style>@keyframes pulse {{ 0% {{ transform: scale(0.8); }} 50% {{ transform: scale(1.1); }} 100% {{ transform: scale(1); }} }}</style>
                        `;
                    }} else {{
                        throw new Error(data.detail || 'Confirmation failed');
                    }}
                }} catch (error) {{
                    alert('Error: ' + error.message);
                    resetSlider();
                }}
            }}

            function resetSlider() {{
                confirmedInput.value = 'false';
                handle.innerHTML = '<span class="handle-icon">☰</span>';
                text.textContent = 'SLIDE TO CONFIRM →';
                handle.style.background = 'linear-gradient(135deg, #8B0000 0%, #5C0000 100%)';
                fill.style.background = 'linear-gradient(90deg, #D4AF37 0%, #FFD700 100%)';
                handle.style.transition = 'transform 0.3s ease';
                fill.style.transition = 'width 0.3s ease';
                updateSlider(0);
                setTimeout(() => {{
                    handle.style.transition = '';
                    fill.style.transition = '';
                }}, 300);
            }}

            function confirmDelivery(e) {{
                return false; // Handled by slider
            }}
        </script>
    </body>
    </html>
    """

    return HTMLResponse(content=html_content)


@router.post("/api/delivery/{voucher_type}/{token}/confirm")
@limiter.limit("10/minute")  # 🔒 SECURITY FIX: Rate limit prevents spam/brute force on public endpoint
async def confirm_delivery(
    voucher_type: str,
    token: str,
    request: Request
):
    """
    Confirm delivery (called from the public page).
    No authentication required - secured by unique token.
    Silently captures IP, GPS, and device info for theft prevention.
    """
    import json
    body = await request.json()
    name = body.get('name', '').strip()

    # Optional phone (not required anymore with slide-to-confirm)
    phone = body.get('phone', '').strip()

    # ========== SILENT TRACKING DATA (for theft prevention) ==========
    client_ip = body.get('client_ip', '')
    client_lat = body.get('client_lat', '')
    client_lng = body.get('client_lng', '')
    client_device = body.get('client_device', '')

    # Also capture server-side IP
    server_ip = request.client.host if request.client else ''

    if not name:
        raise HTTPException(status_code=400, detail="Name is required")

    voucher, collection = await get_voucher_by_token(voucher_type, token)

    if not voucher:
        raise HTTPException(status_code=404, detail="Invalid or expired delivery token")

    if voucher.get('delivery_status') == 'delivered':
        raise HTTPException(status_code=400, detail="Delivery already confirmed")

    # Build confirmed_by string
    confirmed_by = f"{name}" + (f" ({phone})" if phone else "")

    now = get_ist_now_isoformat()

    # Update delivery status with tracking data
    update_data = {
        "delivery_status": "delivered",
        "delivered_at": now,
        "delivery_confirmed_by": confirmed_by,
        # SILENT TRACKING - stored but not shown to user
        "delivery_tracking": {
            "client_ip": client_ip,
            "server_ip": server_ip,
            "gps_lat": client_lat,
            "gps_lng": client_lng,
            "device": client_device[:500] if client_device else "",  # Limit length
            "captured_at": now
        }
    }

    result = await collection.update_one(
        {"delivery_token": token, "delivery_status": {"$ne": "delivered"}},
        {"$set": update_data}
    )

    if result.modified_count == 0:
        raise HTTPException(status_code=409, detail="Delivery was already confirmed by someone else")

    # Invalidate cache (challan delivery has no ledger impact)
    if voucher_type in ('settlement', 'supplier_return'):
        await invalidate_cache(f"ledger:supplier:{voucher.get('supplier_id')}")
        await invalidate_cache("ledger:*")

    # 🔒 SECURITY FIX CVE-NJ-003: Sanitize user input before logging to prevent log injection
    from app.utils.security import sanitize_for_logging
    safe_confirmed_by = sanitize_for_logging(confirmed_by)
    logging.info(f"Delivery confirmed for {voucher_type} {voucher.get('id', '')[-6:]} by {safe_confirmed_by}")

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
        {"_id": 0, "id": 1, "supplier_name": 1, "settlement_date": 1, "amount": 1, "courier": 1, "delivery_status": 1, "voucher_generated_at": 1}
    ).sort("voucher_generated_at", -1).to_list(None)

    # Get pending supplier returns
    pending_returns = await database.db.supplier_returns.find(
        {"delivery_status": "pending", "deleted_at": None, "delivery_token": {"$ne": None}},
        {"_id": 0, "id": 1, "supplier_name": 1, "return_date": 1, "fine_metal_returned": 1, "courier": 1, "delivery_status": 1, "voucher_generated_at": 1}
    ).sort("voucher_generated_at", -1).to_list(None)

    # Get recently delivered (last 7 days)
    seven_days_ago = (datetime.now() - timedelta(days=7)).isoformat()

    recent_deliveries_settlements = await database.db.settlements.find(
        {"delivery_status": "delivered", "deleted_at": None, "delivered_at": {"$gte": seven_days_ago}},
        {"_id": 0, "id": 1, "supplier_name": 1, "delivered_at": 1, "delivery_confirmed_by": 1, "amount": 1}
    ).sort("delivered_at", -1).limit(20).to_list(None)

    recent_deliveries_returns = await database.db.supplier_returns.find(
        {"delivery_status": "delivered", "deleted_at": None, "delivered_at": {"$gte": seven_days_ago}},
        {"_id": 0, "id": 1, "supplier_name": 1, "delivered_at": 1, "delivery_confirmed_by": 1, "fine_metal_returned": 1}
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


# ============ DELIVERY MANAGEMENT ENDPOINTS (Admin/Staff Only) ============

@router.post("/api/delivery/settlements")
async def create_manual_settlement_delivery(
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """
    Create a manual settlement delivery record.
    Admin/Staff only - for adding deliveries that weren't generated through settlements.
    """
    from app.models.user import UserRole
    if current_user.get('role') not in [UserRole.ADMIN, UserRole.STAFF]:
        raise HTTPException(status_code=403, detail="Admin/Staff access required")

    body = await request.json()
    supplier_name = body.get('supplier_name', '').strip()
    amount = body.get('amount', 0)
    courier = body.get('courier', '').strip()
    notes = body.get('notes', '').strip()

    if not supplier_name:
        raise HTTPException(status_code=400, detail="supplier_name is required")
    if amount <= 0:
        raise HTTPException(status_code=400, detail="amount must be positive")

    # Generate unique IDs and token
    import uuid
    delivery_id = str(uuid.uuid4())
    delivery_token = generate_delivery_token()

    now = get_ist_now_isoformat()

    # Create manual settlement record
    settlement_data = {
        "id": delivery_id,
        "supplier_name": supplier_name,
        "supplier_id": f"MANUAL-{supplier_name[:20].upper()}",
        "settlement_date": now.split('T')[0],
        "amount": amount,
        "courier": courier,
        "delivery_status": "pending",
        "delivery_token": delivery_token,
        "voucher_generated_at": now,
        "notes": notes,
        "created_at": now,
        "deleted_at": None,
        "is_manual_delivery": True,  # Flag to identify manual deliveries
        "auto_cleanup": True         # Eligible for 72hr cleanup after delivery
    }

    await database.db.settlements.insert_one(settlement_data)

    return {
        "success": True,
        "message": "Manual settlement delivery created",
        "delivery_id": delivery_id,
        "delivery_token": delivery_token
    }


@router.post("/api/delivery/supplier-returns")
async def create_manual_return_delivery(
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """
    Create a manual supplier return delivery record.
    Admin/Staff only - for adding return deliveries that weren't generated through returns.
    """
    from app.models.user import UserRole
    if current_user.get('role') not in [UserRole.ADMIN, UserRole.STAFF]:
        raise HTTPException(status_code=403, detail="Admin/Staff access required")

    body = await request.json()
    supplier_name = body.get('supplier_name', '').strip()
    fine_metal_returned = body.get('fine_metal_returned', 0)
    courier = body.get('courier', '').strip()
    notes = body.get('notes', '').strip()

    if not supplier_name:
        raise HTTPException(status_code=400, detail="supplier_name is required")
    if fine_metal_returned <= 0:
        raise HTTPException(status_code=400, detail="fine_metal_returned must be positive")

    # Generate unique IDs and token
    import uuid
    delivery_id = str(uuid.uuid4())
    delivery_token = generate_delivery_token()

    now = get_ist_now_isoformat()

    # Create manual return record
    return_data = {
        "id": delivery_id,
        "supplier_name": supplier_name,
        "supplier_id": f"MANUAL-{supplier_name[:20].upper()}",
        "return_date": now.split('T')[0],
        "fine_metal_returned": fine_metal_returned,
        "courier": courier,
        "delivery_status": "pending",
        "delivery_token": delivery_token,
        "voucher_generated_at": now,
        "notes": notes,
        "created_at": now,
        "deleted_at": None,
        "is_manual_delivery": True,  # Flag to identify manual deliveries
        "auto_cleanup": True         # Eligible for 72hr cleanup after delivery
    }

    await database.db.supplier_returns.insert_one(return_data)

    return {
        "success": True,
        "message": "Manual return delivery created",
        "delivery_id": delivery_id,
        "delivery_token": delivery_token
    }


@router.get("/api/delivery/all")
async def get_all_deliveries_with_tracking(
    current_user: dict = Depends(get_current_user)
):
    """
    Get ALL deliveries (pending and delivered) with full tracking details.
    Admin/Staff only - shows IP, GPS, device info for theft prevention.
    """
    from app.models.user import UserRole
    if current_user.get('role') not in [UserRole.ADMIN, UserRole.STAFF]:
        raise HTTPException(status_code=403, detail="Admin/Staff access required")

    # Auto-cleanup: remove delivered entries older than 72 hours (lazy cleanup)
    await cleanup_old_delivered_entries()

    # Get all settlements (excluding deleted)
    all_settlements = await database.db.settlements.find(
        {"deleted_at": None, "delivery_token": {"$ne": None}},
        {"_id": 0}
    ).sort("voucher_generated_at", -1).to_list(None)

    # Get all supplier returns (excluding deleted)
    all_returns = await database.db.supplier_returns.find(
        {"deleted_at": None, "delivery_token": {"$ne": None}},
        {"_id": 0}
    ).sort("voucher_generated_at", -1).to_list(None)

    # Add type field for frontend
    for s in all_settlements:
        s['type'] = 'settlement'
    for r in all_returns:
        r['type'] = 'supplier_return'

    return {
        "deliveries": all_settlements + all_returns,
        "total": len(all_settlements) + len(all_returns)
    }


@router.put("/api/delivery/{voucher_type}/{delivery_id}")
async def update_delivery_details(
    voucher_type: str,
    delivery_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """
    Update delivery details (courier, notes) for pending deliveries.
    Admin/Staff only.
    """
    from app.models.user import UserRole
    if current_user.get('role') not in [UserRole.ADMIN, UserRole.STAFF]:
        raise HTTPException(status_code=403, detail="Admin/Staff access required")

    if voucher_type not in ['settlement', 'supplier_return']:
        raise HTTPException(status_code=400, detail="Invalid voucher type")

    body = await request.json()
    courier = body.get('courier', '').strip()
    notes = body.get('notes', '').strip()

    # Determine collection
    collection = database.db.settlements if voucher_type == 'settlement' else database.db.supplier_returns

    # Build update data
    update_data = {}
    if courier:
        update_data['courier'] = courier
    if notes:
        update_data['notes'] = notes

    if not update_data:
        raise HTTPException(status_code=400, detail="No fields to update")

    # Update delivery
    result = await collection.update_one(
        {"id": delivery_id, "deleted_at": None},
        {"$set": update_data}
    )

    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Delivery not found or no changes made")

    return {
        "success": True,
        "message": "Delivery updated successfully"
    }


# ── Admin: Mark delivery as delivered (when supplier forgot to scan QR) ──────

@router.put("/api/delivery/{voucher_type}/{delivery_id}/mark-delivered")
async def admin_mark_delivered(
    voucher_type: str,
    delivery_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """
    Admin-only: Manually mark a pending delivery as delivered.
    Used when the supplier delivered the parcel but forgot to scan the QR code.
    Records the admin's username as the confirming person.
    """
    from app.models.user import UserRole
    if current_user.get('role') != UserRole.ADMIN.value:
        raise HTTPException(status_code=403, detail="Admin access required to manually mark deliveries")

    if voucher_type not in ['settlement', 'supplier_return']:
        raise HTTPException(status_code=400, detail="Invalid voucher type")

    collection = database.db.settlements if voucher_type == 'settlement' else database.db.supplier_returns

    existing = await collection.find_one({"id": delivery_id, "deleted_at": None})
    if not existing:
        raise HTTPException(status_code=404, detail="Delivery not found")

    if existing.get("delivery_status") == "delivered":
        raise HTTPException(status_code=400, detail="Already marked as delivered")

    now = get_ist_now_isoformat()
    admin_name = current_user.get("full_name") or current_user.get("username", "Admin")

    result = await collection.update_one(
        {"id": delivery_id, "delivery_status": {"$ne": "delivered"}},
        {"$set": {
            "delivery_status": "delivered",
            "delivered_at": now,
            "delivery_confirmed_by": f"Admin override: {admin_name}",
            "admin_marked": True,
            "delivery_tracking": {
                "server_ip": "admin_override",
                "captured_at": now,
                "device": f"Manual mark by admin {admin_name}",
            }
        }}
    )

    if result.modified_count == 0:
        raise HTTPException(status_code=409, detail="Could not update — delivery may already be confirmed")

    logging.info(f"Admin {admin_name} manually marked delivery {delivery_id} ({voucher_type}) as delivered")
    return {"success": True, "message": f"Delivery marked as delivered by {admin_name}", "delivered_at": now}


# ── Cleanup: Delete delivered entries older than 72 hours ────────────────────

async def cleanup_old_delivered_entries():
    """
    Delete delivery entries that were marked as delivered more than 72 hours ago.
    Called automatically on every GET /delivery/all fetch (lazy cleanup).
    Also called by the scheduler job for background cleanup.
    """
    from datetime import datetime, timedelta, timezone

    cutoff = (datetime.now(timezone.utc) - timedelta(hours=72)).isoformat()

    # SAFETY: Only delete lightweight delivery stubs created via POST /delivery/settlements
    # and POST /delivery/supplier-returns. Real financial settlement/return records also get
    # a delivery_token when their PDF is downloaded — is_manual_delivery=True distinguishes
    # the stubs from the real records. DO NOT remove this filter.
    deleted_s = await database.db.settlements.delete_many({
        "delivery_status": "delivered",
        "delivered_at": {"$lte": cutoff},
        "delivery_token": {"$ne": None},
        "is_manual_delivery": True,
    })

    deleted_r = await database.db.supplier_returns.delete_many({
        "delivery_status": "delivered",
        "delivered_at": {"$lte": cutoff},
        "delivery_token": {"$ne": None},
        "is_manual_delivery": True,
    })

    total = deleted_s.deleted_count + deleted_r.deleted_count
    if total > 0:
        logging.info(f"72hr cleanup: deleted {deleted_s.deleted_count} settlement + {deleted_r.deleted_count} return delivery entries")
