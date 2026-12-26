"""Celery background task configuration with synchronous fallback for local dev."""

from celery import Celery

from app.core.config import get_settings

settings = get_settings()

celery_app = Celery(
    "pharmiq",
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
)
celery_app.conf.task_always_eager = settings.CELERY_TASK_ALWAYS_EAGER
celery_app.conf.task_serializer = "json"
celery_app.conf.result_serializer = "json"
celery_app.conf.accept_content = ["json"]


@celery_app.task(name="pharmiq.process_prescription_ocr")
def process_prescription_ocr_task(prescription_id: str) -> dict:
    """Background Celery task for prescription OCR & formulation matching."""
    from app.db.session import SessionLocal
    from app.services.prescription_pipeline import run_prescription_ai_pipeline

    db = SessionLocal()
    try:
        job = run_prescription_ai_pipeline(db, prescription_id)
        return {"prescription_id": prescription_id, "job_id": job.id, "status": job.status.value}
    finally:
        db.close()
