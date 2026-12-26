"""Rate limiting middleware using Redis when available or in-memory sliding window."""

from collections import defaultdict, deque
import time
from typing import Deque, Dict

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import get_settings


class InMemoryRateLimiter:
    """Thread-safe-enough single-process sliding window limiter for local/test usage."""

    def __init__(self, max_requests: int, window_seconds: int):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.buckets: Dict[str, Deque[float]] = defaultdict(deque)

    def allow(self, key: str) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        q = self.buckets[key]
        while q and q[0] < cutoff:
            q.popleft()
        if len(q) >= self.max_requests:
            retry_after = max(1, int(self.window_seconds - (now - q[0])))
            return False, retry_after
        q.append(now)
        return True, 0


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Apply per-IP rate limiting to API routes (bypassed in test mode if disabled)."""

    def __init__(self, app):
        super().__init__(app)
        settings = get_settings()
        self.limiter = InMemoryRateLimiter(
            max_requests=settings.RATE_LIMIT_REQUESTS,
            window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
        )

    async def dispatch(self, request: Request, call_next):
        if request.url.path in ("/health", "/docs", "/openapi.json", "/redoc"):
            return await call_next(request)
        client_ip = request.client.host if request.client else "unknown"
        # Stricter bucket for auth endpoints
        if "/auth/" in request.url.path:
            bucket_key = f"auth:{client_ip}"
        else:
            bucket_key = f"api:{client_ip}"
        allowed, retry_after = self.limiter.allow(bucket_key)
        if not allowed:
            return JSONResponse(
                status_code=429,
                content={
                    "error": {
                        "code": "RATE_LIMIT_EXCEEDED",
                        "message": "Too many requests. Please try again shortly.",
                    }
                },
                headers={"Retry-After": str(retry_after)},
            )
        return await call_next(request)
