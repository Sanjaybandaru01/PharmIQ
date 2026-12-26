"""PHARMIQ FastAPI Application Entrypoint."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.routers import (
    admin,
    auth,
    discovery,
    files,
    location,
    notifications,
    patients,
    pharmacy,
    prescriptions,
    sales,
)
from app.bootstrap import seed_reference_catalogue
from app.core.config import get_settings
from app.core.rate_limit import RateLimitMiddleware
from app.db.base import Base
from app.db.session import SessionLocal, engine
import app.models  # noqa: F401


_db_initialized = False


def ensure_db_initialized() -> None:
    """Ensure tables exist and reference medicine catalogue is seeded once per process."""
    global _db_initialized
    if _db_initialized:
        return
    settings = get_settings()
    if settings.is_vercel and not settings.is_postgres:
        # Never use ephemeral/read-only SQLite in Vercel serverless production.
        return
    # Production Postgres schema is managed via Alembic; avoid 25+ DDL introspection queries on cold start.
    if not (settings.is_postgres and (settings.is_vercel or settings.ENVIRONMENT == "production")):
        Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        from app.models.medicine import MedicineCatalogue

        if db.query(MedicineCatalogue.id).first() is None:
            seed_reference_catalogue(db)
        _db_initialized = True
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        ensure_db_initialized()
    except Exception:
        # Let /health surface exact DB connectivity status instead of failing cold-start ASGI boot.
        pass
    yield


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="PHARMIQ API",
        description=(
            "AI-Powered Medicine Discovery & Pharmacy Availability Comparison Platform. "
            "Enforces strict 3-role RBAC (PATIENT, PHARMACY_OWNER, ADMIN) and pharmacist-in-the-loop safety."
        ),
        version=settings.APP_VERSION,
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(RateLimitMiddleware)

    @app.exception_handler(HTTPException)
    async def custom_http_exception_handler(_request: Request, exc: HTTPException):
        detail = exc.detail if isinstance(exc.detail, dict) else {"code": "HTTP_ERROR", "message": str(exc.detail)}
        return JSONResponse(status_code=exc.status_code, content={"error": detail})

    @app.get("/health", tags=["System"])
    def health_check():
        from app.core.storage import get_storage_provider

        db_configured = not (settings.is_vercel and not settings.is_postgres)
        db_ok = False
        if db_configured:
            try:
                ensure_db_initialized()
                with engine.connect() as conn:
                    conn.execute(text("SELECT 1"))
                db_ok = True
            except Exception:
                db_ok = False

        storage_ok = False
        try:
            get_storage_provider()
            storage_ok = True
        except Exception:
            storage_ok = False

        from app.ai.ocr_service import is_tesseract_ready

        ocr_service_configured = bool((settings.OCR_SERVICE_URL or "").strip() and (settings.OCR_SERVICE_TOKEN or "").strip())
        ocr_configured = ocr_service_configured or is_tesseract_ready(settings.TESSERACT_CMD)
        return {
            "status": "healthy" if (db_ok and storage_ok) else "degraded",
            "service": "PHARMIQ API",
            "version": settings.APP_VERSION,
            "environment": settings.ENVIRONMENT,
            "database_configured": db_configured,
            "database_connected": db_ok,
            "storage_backend": settings.STORAGE_BACKEND,
            "storage_configured": storage_ok,
            "ocr_provider": "tesseract_ocr",
            "ocr_configured": ocr_configured,
            "ocr_service_configured": ocr_service_configured,
            "celery_eager": settings.CELERY_TASK_ALWAYS_EAGER,
            "background_processing": "inline_eager" if settings.CELERY_TASK_ALWAYS_EAGER else "celery_redis",
            "serverless": settings.is_vercel,
        }

    prefix = settings.API_V1_PREFIX
    app.include_router(auth.router, prefix=prefix)
    app.include_router(location.router, prefix=prefix)
    app.include_router(patients.router, prefix=prefix)
    app.include_router(prescriptions.router, prefix=prefix)
    app.include_router(discovery.router, prefix=prefix)
    app.include_router(pharmacy.router, prefix=prefix)
    app.include_router(sales.router, prefix=prefix)
    app.include_router(admin.router, prefix=prefix)
    app.include_router(files.router, prefix=prefix)
    app.include_router(notifications.router, prefix=prefix)

    return app


app = create_app()
