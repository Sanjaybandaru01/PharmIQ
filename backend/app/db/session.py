"""Database engine and session management."""

from typing import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import get_settings

settings = get_settings()
db_url = settings.sqlalchemy_database_url

engine_kwargs: dict = {
    "pool_pre_ping": True,
    "future": True,
}
if db_url.startswith("sqlite"):
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    if settings.USE_NULL_POOL:
        engine_kwargs["poolclass"] = NullPool
    else:
        # Compact warm pool for Fluid Compute / long-lived workers; avoids repeated TLS handshakes per request.
        engine_kwargs["pool_size"] = 2
        engine_kwargs["max_overflow"] = 3
        engine_kwargs["pool_recycle"] = 300
        engine_kwargs["pool_timeout"] = 10
    # Supavisor / PgBouncer transaction poolers (:6543) do not support prepared statements in psycopg3.
    if ":6543" in db_url or settings.use_serverless_null_pool:
        engine_kwargs["connect_args"] = {"prepare_threshold": None}

engine = create_engine(db_url, **engine_kwargs)

if db_url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, class_=Session)


def get_db() -> Generator[Session, None, None]:
    """Yield a database session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
