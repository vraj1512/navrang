"""
Request ID Middleware

Adds unique request ID to every request for debugging and tracing.
Also adds security headers to prevent clickjacking, XSS, and MIME sniffing attacks.
Enforces request body size limits to prevent JSON flood DoS attacks.
"""
import uuid
import logging
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

# Maximum request body sizes (in bytes)
MAX_JSON_BODY_SIZE = 1 * 1024 * 1024  # 1MB for JSON requests
MAX_UPLOAD_BODY_SIZE = 15 * 1024 * 1024  # 15MB for file uploads


class RequestIDMiddleware(BaseHTTPMiddleware):
    """Add unique request ID and security headers to every incoming request"""
    
    async def dispatch(self, request, call_next):
        request_id = str(uuid.uuid4())
        request.state.request_id = request_id
        
        safe_path = (
            request.url.path
            .replace('\n', ' ')
            .replace('\r', ' ')
            .replace('\t', ' ')
        )

        logging.info(f"[{request_id}] {request.method} {safe_path}")
        
        # SECURITY FIX #17: Check Content-Length to prevent JSON flood DoS
        content_length = request.headers.get("content-length")
        content_type = request.headers.get("content-type", "")
        
        if content_length:
            try:
                body_size = int(content_length)
                
                # File uploads get higher limit
                if "multipart/form-data" in content_type:
                    max_size = MAX_UPLOAD_BODY_SIZE
                else:
                    max_size = MAX_JSON_BODY_SIZE
                
                if body_size > max_size:
                    logging.warning(f"[{request_id}] Request body too large: {body_size} bytes (max: {max_size})")
                    return JSONResponse(
                        status_code=413,
                        content={"detail": f"Request body too large. Maximum size: {max_size // (1024*1024)}MB"},
                        headers={"X-Request-ID": request_id}
                    )
            except ValueError:
                pass  # Invalid content-length header, let the request proceed
        
        try:
            response = await call_next(request)
            response.headers["X-Request-ID"] = request_id

            # Security headers - Note: CSP is set in server.py add_security_headers middleware
            # which runs after this and provides a more comprehensive policy
            response.headers["X-Frame-Options"] = "DENY"
            response.headers["X-Content-Type-Options"] = "nosniff"
            response.headers["X-XSS-Protection"] = "1; mode=block"
            response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
            response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
            # CSP removed - set in server.py add_security_headers middleware to avoid duplication

            return response
        except Exception as e:
            logging.error(f"[{request_id}] Request failed: {str(e)}")
            raise
