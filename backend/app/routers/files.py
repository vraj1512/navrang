"""
File Upload API Routes
Cloudflare R2 storage management for images
"""
from fastapi import APIRouter, Depends, HTTPException, Request, File, UploadFile, Query
from fastapi.responses import RedirectResponse, StreamingResponse
from datetime import datetime, timezone
import asyncio
import hashlib
import logging
import re
import os
from typing import Optional
from urllib.parse import unquote  # P0 FIX: For URL-decoding image_key

# Import dependencies from app/
from app import database
from app.models.user import UserRole
from app.dependencies import (
    get_current_user,
    require_role,
    session_firm,
)
from app.services.r2_service import get_r2_client
from app.utils.security import validate_image_file, generate_unique_filename
from app.config import Config



# R2 Configuration
from botocore.exceptions import ClientError

router = APIRouter()

# Get R2 config
R2_BUCKET_NAME = os.environ.get('R2_BUCKET_NAME')
R2_PUBLIC_URL = os.environ.get('R2_PUBLIC_URL')


def _image_key_pattern(image_key: str) -> str:
    """Match a stored key at the end of any URL form, with optional query."""
    return rf"(?:^|/){re.escape(image_key)}(?:\?.*)?$"


def _sniffed_image_type(content: bytes) -> str:
    """Content type from magic bytes, never from the client's claim.

    validate_image_file already rejected anything that is not JPEG/PNG/WebP,
    so one of these signatures always matches for stored uploads.
    """
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        return "image/webp"
    return "image/jpeg"


def _reference_conditions(field: str, references: list[str], pattern: str) -> list[dict]:
    """Exact references plus a URL-tail match for older full-URL records."""
    return [
        {field: {"$in": references}},
        {field: {"$regex": pattern}},
    ]


async def _is_referenced_by_jewellery_entry(image_key: str) -> bool:
    """Allow legacy entry images that predate the file_uploads registry.

    Older jewellery entries stored the R2 key directly but were created before
    file_uploads tracking was introduced. Keep the authenticated image proxy
    closed to arbitrary R2 keys while preserving those live database references.
    """
    entries = getattr(database.db, "jewellery_entries", None)
    if entries is None:
        return False

    references = [image_key, f"/api/images/{image_key}"]
    if R2_PUBLIC_URL:
        references.append(f"{R2_PUBLIC_URL.rstrip('/')}/{image_key}")

    pattern = _image_key_pattern(image_key)
    conditions: list[dict] = []
    for field in ("voucher_image", "voucher_images", "items.jewellery_image", "items.jewellery_images"):
        conditions.extend(_reference_conditions(field, references, pattern))

    linked = await entries.find_one(
        {"$or": conditions},
        {"_id": 1},
    )
    return linked is not None


async def _is_referenced_by_invoice(image_key: str) -> bool:
    """Allow invoice photos stored before upload registry tracking was added."""
    invoices = getattr(database.db, "invoices", None)
    if invoices is None:
        return False
    references = [image_key, f"/api/images/{image_key}"]
    if R2_PUBLIC_URL:
        references.append(f"{R2_PUBLIC_URL.rstrip('/')}/{image_key}")

    pattern = _image_key_pattern(image_key)
    conditions: list[dict] = []
    for field in ("items.item_image", "items.item_images"):
        conditions.extend(_reference_conditions(field, references, pattern))

    linked = await invoices.find_one(
        {"$or": conditions},
        {"_id": 1},
    )
    return linked is not None


async def _is_referenced_by_stock_item(image_key: str) -> bool:
    """Allow stock photos selected from the orphan picker after they are linked."""
    stock_items = getattr(database.db, "stock_items", None)
    if stock_items is None:
        return False
    references = [image_key, f"/api/images/{image_key}"]
    if R2_PUBLIC_URL:
        references.append(f"{R2_PUBLIC_URL.rstrip('/')}/{image_key}")

    pattern = _image_key_pattern(image_key)
    conditions: list[dict] = []
    for field in ("image_urls", "thumbnail_url", "supplier_tag_image_url", "supplier_tag_image_urls"):
        conditions.extend(_reference_conditions(field, references, pattern))

    linked = await stock_items.find_one(
        {
            "$and": [
                {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
                {"$or": conditions},
            ],
        },
        {"_id": 1},
    )
    return linked is not None


async def _is_known_object(object_key: str) -> bool:
    """Only sign bucket keys the application registered or still references.

    A syntactically valid key is not proof the caller may read it. Without this
    check every signed-URL endpoint is an authenticated R2 signing oracle: any
    logged-in user could sign an arbitrary object key.
    """
    upload = await database.db.file_uploads.find_one(
        {"key": object_key},
        {"_id": 0, "key": 1},
    )
    return bool(
        upload
        or await _is_referenced_by_jewellery_entry(object_key)
        or await _is_referenced_by_invoice(object_key)
        or await _is_referenced_by_stock_item(object_key)
    )


@router.post("/upload")
async def upload_file(
    request: Request,
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user)  # Require authentication
):
    try:
        # CRITICAL FIX: Stream file in chunks to prevent memory exhaustion (DoS protection)
        # A malicious client can send fake Content-Length header then stream GB of data
        # Solution: Read in chunks with a hard limit, abort if exceeded
        
        MAX_FILE_SIZE = 10 * 1024 * 1024  # 10MB in bytes
        CHUNK_SIZE = 64 * 1024  # 64KB chunks
        
        # Optional early rejection based on Content-Length (untrusted, but fast fail)
        content_length = request.headers.get("content-length")
        if content_length:
            try:
                declared_size = int(content_length)
                if declared_size > MAX_FILE_SIZE:
                    raise HTTPException(
                        status_code=400,
                        detail=f"File size ({declared_size / (1024 * 1024):.2f}MB) exceeds 10MB limit. Please upload a smaller file."
                    )
            except ValueError:
                pass  # Invalid Content-Length, continue with streaming check
        
        # CRITICAL: Stream file in chunks with hard size limit (defense-in-depth)
        # This prevents memory exhaustion even if Content-Length header is spoofed
        chunks = []
        total_size = 0
        
        while True:
            chunk = await file.read(CHUNK_SIZE)
            if not chunk:
                break
            total_size += len(chunk)
            
            # Hard limit check - abort immediately if exceeded
            if total_size > MAX_FILE_SIZE:
                # Clear any buffered chunks to free memory
                chunks.clear()
                raise HTTPException(
                    status_code=400,
                    detail=f"File size exceeds 10MB limit. Upload aborted at {total_size / (1024 * 1024):.2f}MB."
                )
            
            chunks.append(chunk)
        
        # Combine chunks only after full validation
        file_content = b''.join(chunks)
        chunks.clear()  # Free memory immediately
        
        actual_size_mb = len(file_content) / (1024 * 1024)

        # Validate file type with magic byte checking
        if not validate_image_file(file, file_content):
            raise HTTPException(
                status_code=400,
                detail="Invalid file type. Only JPEG, PNG, and WebP images are allowed."
            )

        # CRITICAL FIX: Validate image dimensions to prevent resource exhaustion
        try:
            from PIL import Image
            import io

            image = Image.open(io.BytesIO(file_content))
            width, height = image.size

            # Maximum dimensions: 4096x4096 (prevents DoS via huge images)
            MAX_DIMENSION = 4096
            if width > MAX_DIMENSION or height > MAX_DIMENSION:
                raise HTTPException(
                    status_code=400,
                    detail=f"Image dimensions ({width}x{height}) exceed maximum allowed ({MAX_DIMENSION}x{MAX_DIMENSION}). Please resize your image."
                )

            # Minimum dimensions: 100x100 (prevent tiny/corrupted images)
            MIN_DIMENSION = 100
            if width < MIN_DIMENSION or height < MIN_DIMENSION:
                raise HTTPException(
                    status_code=400,
                    detail=f"Image dimensions ({width}x{height}) are too small. Minimum size is {MIN_DIMENSION}x{MIN_DIMENSION}."
                )

            # Check total pixels (prevent decompression bombs)
            MAX_PIXELS = 16_777_216  # 4096 * 4096
            if width * height > MAX_PIXELS:
                raise HTTPException(
                    status_code=400,
                    detail=f"Image has too many pixels ({width * height}). Maximum is {MAX_PIXELS}."
                )

            # SECURITY FIX #9: Strip EXIF metadata to prevent GPS/PII leakage
            # Customer photos may contain location data that could reveal home addresses
            clean_image = Image.new(image.mode, image.size)
            clean_image.putdata(list(image.getdata()))

            # COMPRESSION: resize to max 1920 px (longest edge) + quality 85.
            # Invoices/POS/jewellery photos look identical at this setting and shrink
            # to ~30-50% of the original size. Helps R2 storage costs and mobile bandwidth.
            MAX_EDGE = 1920
            w, h = clean_image.size
            if max(w, h) > MAX_EDGE:
                if w >= h:
                    new_w = MAX_EDGE
                    new_h = int(round(h * (MAX_EDGE / w)))
                else:
                    new_h = MAX_EDGE
                    new_w = int(round(w * (MAX_EDGE / h)))
                clean_image = clean_image.resize((new_w, new_h), Image.LANCZOS)

            output_buffer = io.BytesIO()
            # Re-encode in the format the bytes actually are, not the client's
            # claim: a PNG uploaded as image/jpeg must stay a PNG so the stored
            # ContentType (sniffed below) matches the stored body.
            detected_format = (image.format or "").upper()
            img_format = detected_format if detected_format in ("JPEG", "PNG", "WEBP") else (
                'JPEG' if file.content_type in ['image/jpeg', 'image/jpg'] else 'PNG' if file.content_type == 'image/png' else 'WEBP'
            )
            if img_format == 'JPEG':
                # JPEG must be RGB — convert if needed (e.g., RGBA from screenshots)
                if clean_image.mode != 'RGB':
                    clean_image = clean_image.convert('RGB')
                clean_image.save(output_buffer, format='JPEG', quality=85, optimize=True, progressive=True)
            elif img_format == 'PNG':
                clean_image.save(output_buffer, format='PNG', optimize=True)
            else:
                clean_image.save(output_buffer, format='WEBP', quality=85, method=6)
            compressed_size_mb = len(output_buffer.getvalue()) / (1024 * 1024)
            file_content = output_buffer.getvalue()
            logging.info(f"Image compressed: {actual_size_mb:.2f}MB → {compressed_size_mb:.2f}MB ({img_format}, max edge {MAX_EDGE}px)")

        except HTTPException:
            raise
        except Exception as e:
            logging.error(f"Image validation error: {str(e)}")
            raise HTTPException(
                status_code=400,
                detail="Invalid or corrupted image file."
            )

        # Generate unique filename
        unique_filename = generate_unique_filename(file.filename)

        # Upload to Cloudflare R2
        # The stored ContentType comes from the validated bytes, not the
        # client header: a JPEG uploaded as image/png must not be served as PNG.
        stored_content_type = _sniffed_image_type(file_content)
        try:
            client = get_r2_client()
            client.put_object(
                Bucket=R2_BUCKET_NAME,
                Key=unique_filename,
                Body=file_content,
                ContentType=stored_content_type
            )
        except ClientError as e:
            logging.error(f"R2 upload error: {str(e)}")
            raise HTTPException(
                status_code=500,
                detail="Failed to upload file to cloud storage. Please check R2 credentials."
            )

        # Track file ownership + content hash (MD5) for duplicate detection
        md5_hash = hashlib.md5(file_content).hexdigest()
        await database.db.file_uploads.insert_one({
            "key": unique_filename,
            "owner_id": current_user.get("id"),
            "uploaded_at": datetime.now(timezone.utc),
            "content_type": stored_content_type,
            "size_bytes": len(file_content),
            "md5": md5_hash,
        })

        # SECURITY FIX: Return API URL instead of direct R2 URL
        # Old: Direct R2 URL (public access, no authentication)
        # New: API URL (requires authentication)
        api_url = f"/api/images/{unique_filename}"

        return {
            "filename": unique_filename,
            "url": api_url  # Returns /api/images/{filename} instead of https://images.nj.zexus.co/{filename}
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Upload error: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Upload failed. Please check the file and try again.")


@router.get("/images/{image_key}")
async def serve_image(
    image_key: str,
    current_user: dict = Depends(get_current_user)  # CRITICAL: Requires authentication
):
    """
    🚀 OPTIMIZED: Serve images via presigned URL redirect.

    Returns a 307 Temporary Redirect to a presigned R2 URL.
    This allows existing <img src="/api/images/..." /> tags to work
    without changes while avoiding bandwidth costs.

    Security:
    1. Requires authentication (no public access)
    2. Presigned URL expires in 5 minutes
    3. Signed with R2 credentials (cannot be forged)
    4. No file data passes through Render

    Backward Compatibility:
    ✅ Existing <img src="/api/images/file.jpg" /> tags keep working
    ✅ No frontend code changes needed
    ✅ Browser follows redirect automatically

    Performance:
    - Before: 200-500ms (proxy entire file through Render)
    - After: 50-100ms + 5ms redirect (direct from R2)
    - Render bandwidth: 100% → ~1KB per image
    """
    try:
        # P0 FIX: URL-decode first, then validate to prevent path traversal via encoding
        decoded_key = unquote(image_key)

        # SECURITY: Validate image_key to prevent path traversal
        # Check both raw and decoded versions for dangerous patterns
        if not decoded_key or '/' in decoded_key or '..' in decoded_key or '\\' in decoded_key:
            raise HTTPException(status_code=400, detail="Invalid image key")

        # Also check for null bytes
        if '\x00' in decoded_key:
            raise HTTPException(status_code=400, detail="Invalid image key")

        # Use decoded key for R2 operations
        image_key = decoded_key

        # A syntactically valid object key is not proof that the caller may
        # obtain a signed URL for it. Every application upload is registered
        # before its URL is returned; reject unknown bucket objects instead of
        # turning this endpoint into an authenticated R2 signing oracle.
        if not await _is_known_object(image_key):
            raise HTTPException(status_code=404, detail="Image not found")

        # Generate presigned URL (signing only, no file transfer)
        from app.utils.presigned_url_utils import get_presigned_url
        
        try:
            presigned_url = get_presigned_url(image_key, expiration_seconds=300)
            logging.info(f"🚀 Redirecting to presigned URL for {image_key} (user: {current_user.get('username', 'unknown')})")
        except Exception as e:
            logging.error(f"Failed to generate presigned URL for {image_key}: {e}")
            raise HTTPException(status_code=500, detail="Failed to generate access URL")

        # Return 307 Temporary Redirect
        # Browser will automatically follow redirect to presigned URL
        from fastapi.responses import RedirectResponse, StreamingResponse
        
        return RedirectResponse(
            url=presigned_url,
            status_code=307,  # Temporary redirect (preserves HTTP method)
            headers={
                "Cache-Control": "no-cache, no-store, must-revalidate",
                "Pragma": "no-cache",
                "Expires": "0"
            }
        )

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error serving image {image_key}: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to serve image")


@router.get("/images/{image_key}/file")
async def stream_image_file(
    image_key: str,
    current_user: dict = Depends(get_current_user)
):
    """Stream the image bytes through the API.

    /api/images/{key} answers with a 307 to a presigned R2 URL, and the bucket
    sends no Access-Control-Allow-Origin header. A browser can therefore paint
    that image but can never read its bytes: fetch(), canvas.toBlob() and the
    Web Share file attachment all fail. Sharing a card photo and downloading a
    photo both need the bytes, so this route serves them from our own origin.
    """
    decoded_key = unquote(image_key)
    if (
        not decoded_key
        or "/" in decoded_key
        or "\\" in decoded_key
        or ".." in decoded_key
        or "\x00" in decoded_key
    ):
        raise HTTPException(status_code=400, detail="Invalid image key")

    if not await _is_known_object(decoded_key):
        raise HTTPException(status_code=404, detail="Image not found")

    try:
        client = get_r2_client()
        obj = client.get_object(Bucket=Config.R2_BUCKET_NAME, Key=decoded_key)
        return StreamingResponse(
            obj["Body"].iter_chunks(chunk_size=64 * 1024),
            media_type=obj.get("ContentType") or "image/jpeg",
            headers={"Cache-Control": "private, max-age=300"},
        )
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error streaming image {decoded_key}: {str(e)}")
        raise HTTPException(status_code=404, detail="Image not found")


@router.get("/r2-images")
async def list_r2_images(
    request: Request,
    firm_id: str = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """List all R2 images with metadata and entry linkage (Admin only).

    L13 (isolation audit): the linkage map used to include ALL invoices,
    so IE1/xxxx bill numbers appeared in the NJ R2 manager. Linkage reads
    are firm-scoped now; orphan classification still walks every collection
    (it returns no ids, and an IE1-referenced photo must not be flagged as
    a deletable orphan in NJ).
    """
    # Outside the try: the broad except below must not turn the firm-gate
    # 403 into a 500.
    scoped_firm = session_firm(firm_id, request)
    try:
        client = get_r2_client()

        # List all objects in R2 bucket
        response = client.list_objects_v2(Bucket=R2_BUCKET_NAME, MaxKeys=1000)

        if 'Contents' not in response:
            return {
                "images": [],
                "total_count": 0,
                "total_size_mb": 0
            }

        # CRITICAL FIX #55: Use aggregation projection to fetch only needed fields
        # Previous: Fetched ALL entry documents (slow with 10k+ entries!)
        # Now: Only fetch image URLs and minimal metadata using projection

        referenced_keys = set()
        entry_map = {}  # key -> entry info
        visible_keys = set()  # keys referenced by entries in THIS firm's scope

        def _link(key, info, visible):
            referenced_keys.add(key)
            if not visible:
                return
            visible_keys.add(key)
            entry_map.setdefault(key, []).append(info)

        # Fetch only essential fields using projection
        entries = await database.db.jewellery_entries.find(
            {},
            {"id": 1, "created_at": 1, "firm_id": 1, "voucher_image": 1, "voucher_images": 1, "items.jewellery_image": 1, "items.supplier_name": 1}
        ).to_list(length=None)

        def _in_scope(doc):
            f = doc.get("firm_id")
            if scoped_firm == "IE1":
                return True  # owner-wide
            return f in (None, "NJ")

        for entry in entries:
            visible = _in_scope(entry)
            # Multi-voucher images (new format)
            if entry.get('voucher_images'):
                for voucher_url in entry['voucher_images']:
                    key = voucher_url.split('/')[-1]
                    _link(key, {
                        'entry_id': entry.get('id'),
                        'created_at': entry.get('created_at'),
                        'type': 'voucher'
                    }, visible)
            # Single voucher image (legacy format - backward compatibility)
            elif entry.get('voucher_image'):
                key = entry['voucher_image'].split('/')[-1]
                _link(key, {
                    'entry_id': entry.get('id'),
                    'created_at': entry.get('created_at'),
                    'type': 'voucher'
                }, visible)

            # Jewellery images from items
            if entry.get('items'):
                for item in entry['items']:
                    if item.get('jewellery_image'):
                        key = item['jewellery_image'].split('/')[-1]
                        _link(key, {
                            'entry_id': entry.get('id'),
                            'created_at': entry.get('created_at'),
                            'supplier_name': item.get('supplier_name'),
                            'type': 'jewellery'
                        }, visible)

        # Also check settlements for voucher images
        settlements = await database.db.settlements.find(
            {},
            {"id": 1, "created_at": 1, "firm_id": 1, "voucher_image": 1, "supplier_id": 1}
        ).to_list(length=None)

        for settlement in settlements:
            if settlement.get('voucher_image'):
                key = settlement['voucher_image'].split('/')[-1]
                _link(key, {
                    'entry_id': settlement.get('id'),
                    'created_at': settlement.get('created_at'),
                    'supplier_id': settlement.get('supplier_id'),
                    'type': 'settlement_voucher'
                }, _in_scope(settlement))

        # Also check invoices for line-item jewellery photos.
        invoices = await database.db.invoices.find(
            {"$or": [
                {"items.item_image": {"$exists": True, "$ne": None}},
                {"items.item_images.0": {"$exists": True}},
            ]},
            {"id": 1, "invoice_number": 1, "created_at": 1, "firm_id": 1, "items.item_image": 1, "items.item_images": 1, "items.item_name": 1}
        ).to_list(length=None)

        for invoice in invoices:
            visible = _in_scope(invoice)
            for item in (invoice.get('items') or []):
                item_images = list(item.get('item_images') or [])
                if item.get('item_image'):
                    item_images.append(item['item_image'])
                for image_url in dict.fromkeys(item_images):
                    key = image_url.split('/')[-1]
                    _link(key, {
                        'entry_id': invoice.get('id'),
                        'created_at': invoice.get('created_at'),
                        'invoice_number': invoice.get('invoice_number'),
                        'item_name': item.get('item_name'),
                        'type': 'invoice_item'
                    }, visible)

        # Process R2 objects
        images = []
        total_size = 0

        for obj in response.get('Contents', []):
            key = obj['Key']
            size_bytes = obj['Size']
            size_mb = size_bytes / (1024 * 1024)
            total_size += size_bytes

            # Check if image is referenced. Orphan = referenced by NOBODY in
            # any firm (never expose IE1 linkage, but never call an IE1 bill
            # photo an orphan either — that would invite deleting live data).
            is_orphaned = key not in referenced_keys
            linked_entries = entry_map.get(key, [])

            images.append({
                'key': key,
                # Note: Frontend uses convertToApiUrl(key) to get authenticated URL
                # No need to return URL since R2 is now private
                'size_mb': round(size_mb, 2),
                'size_bytes': size_bytes,
                'last_modified': obj['LastModified'].isoformat(),
                'is_orphaned': is_orphaned,
                'linked_entries': linked_entries,
                'entry_count': len(linked_entries)
            })

        # Sort by orphaned status (orphaned first) then by last modified
        images.sort(key=lambda x: (not x['is_orphaned'], x['last_modified']), reverse=True)

        return {
            "images": images,
            "total_count": len(images),
            "total_size_mb": round(total_size / (1024 * 1024), 2),
            "orphaned_count": sum(1 for img in images if img['is_orphaned']),
            "linked_count": sum(1 for img in images if not img['is_orphaned'])
        }

    except Exception as e:
        logging.error(f"Error listing R2 images: {e}")
        raise HTTPException(status_code=500, detail="Failed to list R2 images")

@router.delete("/upload/{image_key}")
async def cancel_upload(
    image_key: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Cancel an upload by deleting the image from R2.
    Use this when user clicks X to remove a just-uploaded image.
    Only admin or file owner can delete files.
    """
    try:
        # P0 FIX: URL-decode first, then validate to prevent path traversal via encoding
        decoded_key = unquote(image_key)

        # SECURITY: Validate image_key to prevent path traversal
        if not decoded_key or '/' in decoded_key or '..' in decoded_key or '\\' in decoded_key:
            raise HTTPException(status_code=400, detail="Invalid image key")

        # Also check for null bytes
        if '\x00' in decoded_key:
            raise HTTPException(status_code=400, detail="Invalid image key")

        # Use decoded key for R2 operations
        image_key = decoded_key

        # SECURITY P0 FIX: Check authorization - Admin OR file owner only
        user_role = current_user.get("role")
        user_id = current_user.get("id")

        if user_role != UserRole.ADMIN.value:
            file_record = await database.db.file_uploads.find_one({"key": image_key})
            if not file_record:
                raise HTTPException(status_code=404, detail="File not found")
            if file_record.get("owner_id") != user_id:
                raise HTTPException(status_code=403, detail="Forbidden: You can only delete your own files")

        # Delete from R2
        from app.services.r2_service import delete_file_from_r2

        success = delete_file_from_r2(image_key)

        if success:
            # Clean up tracking record
            await database.db.file_uploads.delete_one({"key": image_key})
            logging.info(f"Upload cancelled by user {current_user.get('username')}: {image_key}")
            return {
                "success": True,
                "message": "Image deleted from R2"
            }
        else:
            logging.error(f"Failed to cancel upload for {image_key}")
            raise HTTPException(status_code=500, detail="Failed to delete image from R2")

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error cancelling upload {image_key}: {e}")
        raise HTTPException(status_code=500, detail="Failed to cancel upload")


@router.delete("/r2-images/{image_key}")
async def delete_r2_image(
    image_key: str,
    force: bool = False,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Delete an image from R2 storage (Admin only)"""
    try:
        # P0 FIX: URL-decode first, then validate to prevent path traversal via encoding
        decoded_key = unquote(image_key)

        # SECURITY: Validate image_key to prevent path traversal
        if not decoded_key or '/' in decoded_key or '..' in decoded_key or '\\' in decoded_key:
            raise HTTPException(status_code=400, detail="Invalid image key")

        # Also check for null bytes
        if '\x00' in decoded_key:
            raise HTTPException(status_code=400, detail="Invalid image key")

        # Use decoded key for R2 operations
        image_key = decoded_key

        # CRITICAL FIX #57: Escape regex special characters to prevent injection
        # Previous: Used raw image_key in regex (potential regex injection!)
        # Now: Escape special chars to match literal string only
        escaped_key = re.escape(image_key)

        # OPTIMIZED: Use MongoDB query to find linked entries instead of loading all into memory
        # This is much faster for large databases (10,000+ entries)
        # Updated to support both single voucher_image and multi voucher_images array
        linked_entries_cursor = database.db.jewellery_entries.find(
            {
                "$or": [
                    {"voucher_image": {"$regex": f"{escaped_key}$"}},
                    {"voucher_images": {"$regex": f"{escaped_key}$"}},
                    {"items.jewellery_image": {"$regex": f"{escaped_key}$"}}
                ]
            },
            {"id": 1}  # Only return the id field
        )
        linked_entries = [entry['id'] for entry in await linked_entries_cursor.to_list(length=None)]

        # If linked and not forced, return error
        if linked_entries and not force:
            return {
                "success": False,
                "message": "Image is still linked to entries. Use force=true to delete anyway.",
                "linked_entries": list(set(linked_entries))
            }

        # L13 (isolation audit): the NJ linkage map hides IE1 invoice refs, so
        # an IE1 bill photo can look unlinked here. Never hard-delete a photo
        # an invoice (any firm) still references unless explicitly forced.
        if not force and await _is_referenced_by_invoice(image_key):
            return {
                "success": False,
                "message": "Image is still linked to entries. Use force=true to delete anyway.",
                "linked_entries": []
            }

        # Delete from R2
        client = get_r2_client()
        client.delete_object(Bucket=R2_BUCKET_NAME, Key=image_key)

        # Clean up file upload tracking record
        await database.db.file_uploads.delete_one({"key": image_key})

        logging.info(f"Deleted R2 image: {image_key} (force={force}, linked_entries={len(linked_entries)})")

        return {
            "success": True,
            "message": "Image deleted successfully",
            "was_linked": len(linked_entries) > 0,
            "linked_entries": list(set(linked_entries))
        }

    except ClientError as e:
        if e.response['Error']['Code'] == 'NoSuchKey':
            raise HTTPException(status_code=404, detail="Image not found in R2 storage")
        logging.error(f"Error deleting R2 image: {e}")
        raise HTTPException(status_code=500, detail="Failed to delete image from R2")
    except Exception as e:
        logging.error(f"Error deleting R2 image: {e}")
        raise HTTPException(status_code=500, detail="Failed to delete image")


# ============== SIGNED URL ENDPOINTS (FOR PRIVATE BUCKETS) ==============

@router.get("/files/signed-url")
async def get_signed_url(
    file_url: str,
    expires_in: int = 3600,
    current_user: dict = Depends(get_current_user)
):
    """
    🔒 SECURITY: Generate temporary signed URL for private R2 file
    
    This endpoint allows authenticated users to access private images/PDFs
    without making the R2 bucket public.
    
    Security Features:
    - User MUST be authenticated (httpOnly cookie)
    - URL expires after specified time (default 1 hour)
    - No credentials exposed in URL
    - Works without JWT in Authorization header
    
    Args:
        file_url: R2 file URL or object key
        expires_in: URL validity in seconds (60-86400, default 3600)
    
    Returns:
        Temporary signed URL
    
    Example:
        GET /api/files/signed-url?file_url=uploads/orders/design.jpg
        
        Response:
        {
            "url": "https://...r2.cloudflarestorage.com/...?X-Amz-Signature=...",
            "expires_in": 3600,
            "object_key": "uploads/orders/design.jpg"
        }
    """
    from app.services.r2_service import generate_presigned_url, extract_r2_key_from_url
    
    # Validate expires_in range
    if expires_in < 60 or expires_in > 86400:
        raise HTTPException(
            status_code=400,
            detail="expires_in must be between 60 (1 minute) and 86400 (24 hours)"
        )
    
    try:
        # Extract object key from URL
        object_key = extract_r2_key_from_url(file_url)

        if not await _is_known_object(object_key):
            raise HTTPException(status_code=404, detail="File not found")

        # Generate signed URL
        signed_url = generate_presigned_url(object_key, expires_in)
        
        logging.info(f"✅ Generated signed URL for {object_key} (user: {current_user.get('username')})")
        
        return {
            "url": signed_url,
            "expires_in": expires_in,
            "object_key": object_key
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error generating signed URL for {file_url}: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate signed URL: {str(e)}"
        )


@router.post("/files/signed-urls/batch")
async def get_signed_urls_batch(
    file_urls: list[str],
    expires_in: int = 3600,
    current_user: dict = Depends(get_current_user)
):
    """
    🔒 SECURITY: Generate signed URLs for multiple files (batch operation)
    
    Efficient for loading multiple images at once (order designs, vouchers, etc.)
    
    Args:
        file_urls: List of R2 file URLs or object keys (max 50)
        expires_in: URL validity in seconds
    
    Returns:
        List of signed URLs
    
    Example:
        POST /api/files/signed-urls/batch
        Body: {
            "file_urls": [
                "uploads/orders/design1.jpg",
                "uploads/orders/design2.jpg"
            ],
            "expires_in": 3600
        }
        
        Response:
        {
            "urls": [
                {
                    "url": "https://...signature1",
                    "object_key": "uploads/orders/design1.jpg"
                },
                {
                    "url": "https://...signature2",
                    "object_key": "uploads/orders/design2.jpg"
                }
            ],
            "expires_in": 3600,
            "count": 2
        }
    """
    from app.services.r2_service import generate_presigned_url, extract_r2_key_from_url
    
    # Validate input
    if not file_urls:
        raise HTTPException(status_code=400, detail="No file URLs provided")
    
    if len(file_urls) > 50:
        raise HTTPException(
            status_code=400,
            detail="Maximum 50 files per batch request"
        )
    
    if expires_in < 60 or expires_in > 86400:
        raise HTTPException(
            status_code=400,
            detail="expires_in must be between 60 and 86400 seconds"
        )
    
    try:
        signed_urls = []
        
        for file_url in file_urls:
            object_key = extract_r2_key_from_url(file_url)
            if not await _is_known_object(object_key):
                raise HTTPException(status_code=404, detail=f"File not found: {object_key}")
            signed_url = generate_presigned_url(object_key, expires_in)
            
            signed_urls.append({
                "url": signed_url,
                "object_key": object_key
            })
        
        logging.info(f"✅ Generated {len(signed_urls)} signed URLs (user: {current_user.get('username')})")
        
        return {
            "urls": signed_urls,
            "expires_in": expires_in,
            "count": len(signed_urls)
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error generating batch signed URLs: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate signed URLs: {str(e)}"
        )


# ── Supplier Gallery (purge survivors) ────────────────────────────────────────
# Jewellery images saved by the supplier hard-purge live under
# supplier-galleries/{supplier_id}/{filename}. The generic /images/{image_key}
# proxy cannot match keys containing slashes, so this dedicated route handles
# the whole subtree. Admin-only listing; image serving needs any login.


@router.get("/supplier-gallery")
async def list_supplier_galleries(
    supplier_id: Optional[str] = Query(None, description="Filter to one supplier"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """List supplier gallery folders/files from R2. Admin-only."""
    try:
        client = get_r2_client()
        bucket = Config.R2_BUCKET_NAME
        prefix = f"supplier-galleries/{supplier_id}/" if supplier_id else "supplier-galleries/"

        def _paginate() -> list:
            result = []
            paginator = client.get_paginator("list_objects_v2")
            for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
                for obj in page.get("Contents", []):
                    key = obj["Key"]
                    if key.endswith("/"):
                        continue
                    rest = key[len("supplier-galleries/"):]
                    parts = rest.split("/", 1)
                    result.append({
                        "key": key,
                        "supplier_id": parts[0] if parts else "",
                        "filename": parts[1] if len(parts) > 1 else rest,
                        "size": obj["Size"],
                        "last_modified": obj["LastModified"].isoformat(),
                    })
            return result

        files = await asyncio.to_thread(_paginate)
        return {"files": files, "count": len(files)}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error listing supplier galleries: {e}")
        raise HTTPException(status_code=500, detail="Failed to list gallery")


@router.get("/images/supplier-galleries/{image_path:path}")
async def serve_gallery_image(
    image_path: str,
    current_user: dict = Depends(get_current_user),
):
    """Serve one gallery image through the same presigned-redirect flow as
    /api/images/{key}. Requires login."""
    key = f"supplier-galleries/{image_path}"
    if ".." in key or key != key.strip():
        raise HTTPException(status_code=400, detail="Invalid image key")
    try:
        client = get_r2_client()
        url = client.generate_presigned_url(
            "get_object",
            Params={"Bucket": Config.R2_BUCKET_NAME, "Key": key},
            ExpiresIn=900,
        )
        return RedirectResponse(url=url, status_code=307)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error serving gallery image {key}: {e}")
        raise HTTPException(status_code=404, detail="Gallery image not found")
