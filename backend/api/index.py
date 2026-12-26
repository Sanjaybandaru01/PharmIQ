"""Vercel Python serverless entrypoint for the PHARMIQ FastAPI backend."""

from pathlib import Path
import sys

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.main import app, ensure_db_initialized  # noqa: E402

try:
    ensure_db_initialized()
except Exception:
    # Let /health surface exact DB connectivity status if cold-start DB init is unavailable yet.
    pass

__all__ = ["app"]
