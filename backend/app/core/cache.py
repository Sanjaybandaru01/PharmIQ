"""Lightweight thread-safe TTL cache for non-PHI public read-only reference data."""

from threading import Lock
import time
from typing import Any, Optional


class TTLCache:
    """Bounded in-process TTL cache safe only for public/non-PHI reference data."""

    def __init__(self, ttl_seconds: int = 60, max_entries: int = 128):
        self.ttl_seconds = ttl_seconds
        self.max_entries = max_entries
        self._store: dict[str, tuple[float, Any]] = {}
        self._lock = Lock()

    def get(self, key: str) -> Optional[Any]:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if not entry:
                return None
            expires_at, val = entry
            if now >= expires_at:
                self._store.pop(key, None)
                return None
            return val

    def set(self, key: str, value: Any, ttl_seconds: Optional[int] = None) -> None:
        ttl = self.ttl_seconds if ttl_seconds is None else ttl_seconds
        expires_at = time.monotonic() + ttl
        with self._lock:
            if len(self._store) >= self.max_entries:
                self._store.clear()
            self._store[key] = (expires_at, value)

    def delete_prefix(self, prefix: str) -> None:
        with self._lock:
            for k in [key for key in self._store if key.startswith(prefix)]:
                self._store.pop(k, None)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


public_reference_cache = TTLCache(ttl_seconds=60, max_entries=64)


def invalidate_catalogue_cache() -> None:
    public_reference_cache.delete_prefix("catalogue:")


def invalidate_admin_status_cache() -> None:
    public_reference_cache.delete_prefix("system:has_admin")
