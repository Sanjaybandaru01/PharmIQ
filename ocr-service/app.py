"""Private Dockerized Tesseract OCR microservice for PHARMIQ."""

from contextlib import asynccontextmanager
import hmac
import logging
import os

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile, status

from ocr_engine import (
    OCRProcessingError,
    extract_document_with_tesseract,
    get_tesseract_info,
    warmup_ocr_engine,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("pharmiq.ocr_service")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    warmup_ocr_engine()
    yield


app = FastAPI(
    title="PHARMIQ Private Tesseract OCR Service",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
)


def _verify_service_token(x_ocr_service_token: str | None = Header(default=None)) -> None:
    expected = os.getenv("OCR_SERVICE_TOKEN", "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "OCR_AUTH_NOT_CONFIGURED", "message": "OCR service token is not configured."},
        )
    if not x_ocr_service_token or not hmac.compare_digest(x_ocr_service_token.strip(), expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED_OCR_CLIENT", "message": "Invalid or missing OCR service token."},
        )


@app.get("/health")
def health():
    available, version, langs = get_tesseract_info()
    return {
        "status": "healthy" if available else "degraded",
        "ocr_provider": "tesseract_ocr",
        "tesseract_available": available,
        "tesseract_version": version,
        "english_data_loaded": "eng" in langs,
    }


@app.post("/ocr/extract", dependencies=[Depends(_verify_service_token)])
async def extract_ocr(
    file: UploadFile = File(...),
):
    """Run stateless Tesseract OCR on uploaded prescription image or PDF bytes."""
    file_bytes = await file.read()
    try:
        result = extract_document_with_tesseract(
            file_bytes=file_bytes,
            filename=file.filename or "prescription.png",
            content_type=file.content_type or "",
        )
    except OCRProcessingError as exc:
        logger.warning("OCR_REJECTED error=%s", str(exc))
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "OCR_INVALID_DOCUMENT", "message": str(exc)},
        ) from exc

    logger.info(
        "OCR_EXTRACTED provider=%s pages=%d lines=%d blurry=%s ms=%d",
        result.provider_name,
        result.page_count,
        len(result.lines),
        result.is_blurry,
        result.processing_ms,
    )
    return {
        "provider_name": result.provider_name,
        "model_version": result.model_version,
        "page_count": result.page_count,
        "sharpness_score": result.sharpness_score,
        "is_blurry": result.is_blurry,
        "processing_ms": result.processing_ms,
        "lines": [
            {
                "line_number": ln.line_number,
                "text": ln.text,
                "confidence": ln.confidence,
            }
            for ln in result.lines
        ],
    }
