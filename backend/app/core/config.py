"""Core configuration settings for PHARMIQ."""

from functools import lru_cache
import os
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "PHARMIQ"
    APP_VERSION: str = "1.0.0"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"

    CORS_ORIGINS: str = "http://localhost:3000,http://localhost:8081,http://127.0.0.1:3000"

    # Security & JWT
    JWT_SECRET_KEY: str = "dev-only-pharmiq-jwt-secret-change-in-production-32bytes"
    JWT_REFRESH_SECRET_KEY: str = "dev-only-pharmiq-refresh-secret-change-in-prod-32bytes"
    FILE_SIGNING_SECRET: str = "dev-only-pharmiq-file-signing-secret-change-prod"
    ADMIN_SETUP_TOKEN: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14
    SIGNED_URL_EXPIRE_SECONDS: int = 300

    # Database: SQLite default for seamless local dev; PostgreSQL+PostGIS in Docker/Prod
    DATABASE_URL: str = "sqlite:///./pharmiq_local.db"
    USE_POSTGIS: bool = False
    USE_NULL_POOL: bool = False

    # Redis & Celery
    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str = "redis://localhost:6379/1"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/2"
    CELERY_TASK_ALWAYS_EAGER: bool = True

    # Object Storage
    STORAGE_BACKEND: str = "local_private"
    LOCAL_STORAGE_PATH: str = "./storage_vault"
    BLOB_READ_WRITE_TOKEN: str = ""
    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_STORAGE_BUCKET: str = "pharmiq-private-documents"
    S3_BUCKET_NAME: str = ""
    S3_REGION: str = "ap-south-1"
    S3_ENDPOINT_URL: str = ""
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""

    # AI / OCR (Tesseract OCR — local binary or private Docker OCR service)
    OCR_PROVIDER: str = "tesseract_ocr"
    OCR_SERVICE_URL: str = ""
    OCR_SERVICE_TOKEN: str = ""
    TESSERACT_CMD: str = ""
    OCR_CONFIDENCE_THRESHOLD: float = 0.72

    # Notifications
    SMS_PROVIDER: str = "mock_console"
    EMAIL_PROVIDER: str = "mock_console"

    # Rate Limiting
    RATE_LIMIT_REQUESTS: int = 120
    RATE_LIMIT_WINDOW_SECONDS: int = 60

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip().rstrip("/") for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def sqlalchemy_database_url(self) -> str:
        url = (self.DATABASE_URL or "").strip()
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://") :]
        if url.startswith("postgresql://") and "+psycopg" not in url.split("://", 1)[0]:
            return "postgresql+psycopg://" + url[len("postgresql://") :]
        return url

    @property
    def is_postgres(self) -> bool:
        return self.sqlalchemy_database_url.startswith("postgresql")

    @property
    def is_vercel(self) -> bool:
        return os.getenv("VERCEL", "").strip().lower() in ("1", "true", "yes")

    @property
    def use_serverless_null_pool(self) -> bool:
        return self.USE_NULL_POOL or self.is_vercel

    @property
    def storage_root(self) -> Path:
        path = Path(self.LOCAL_STORAGE_PATH)
        path.mkdir(parents=True, exist_ok=True)
        return path


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
