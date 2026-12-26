"""PHARMIQ FastAPI Application Entrypoint."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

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


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_reference_catalogue(db)
    finally:
        db.close()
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
        return {"status": "ok", "service": "PHARMIQ API", "version": settings.APP_VERSION}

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
