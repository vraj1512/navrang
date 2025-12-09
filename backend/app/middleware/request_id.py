"""
Request ID Middleware

🚨 P1 FIX: Adds unique request ID to every request for debugging and tracing
"""
import uuid
import logging
from starlette.middleware.base import BaseHTTPMiddleware


class RequestIDMiddleware(BaseHTTPMiddleware):
    """Add unique request ID to every incoming request"""
    
    async def dispatch(self, request, call_next):
        request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        request.state.request_id = request_id
        
        logging.info(f"[{request_id}] {request.method} {request.url.path}")
        
        try:
            response = await call_next(request)
            response.headers["X-Request-ID"] = request_id
            return response
        except Exception as e:
            logging.error(f"[{request_id}] Request failed: {str(e)}")
            raise
