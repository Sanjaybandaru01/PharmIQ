"""Unit tests for private Docker Tesseract OCR microservice."""

import io
import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import pymupdf
import pytesseract

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import app  # noqa: E402
import ocr_engine  # noqa: E402


def _make_png(blur: bool = False) -> bytes:
    img = Image.new("RGB", (1200, 500), color="white")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 36)
    except Exception:
        font = ImageFont.load_default()
    draw.text((40, 40), "Tab Paracetamol 650 mg - 10 tabs", fill="black", font=font)
    if blur:
        img = img.filter(ImageFilter.GaussianBlur(radius=7))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_ocr_service_requires_token_and_handles_images_pdfs_and_invalid_files(monkeypatch):
    monkeypatch.setenv("OCR_SERVICE_TOKEN", "unit-test-token")
    monkeypatch.setattr(ocr_engine, "configure_tesseract_cmd", lambda _c="": "tesseract")
    monkeypatch.setattr(pytesseract, "get_tesseract_version", lambda: "5.3.0")
    monkeypatch.setattr(pytesseract, "get_languages", lambda config="": ["eng"])
    monkeypatch.setattr(
        pytesseract,
        "image_to_data",
        lambda *args, **kwargs: {
            "text": ["Tab", "Paracetamol", "650", "mg"],
            "conf": [92, 91, 90, 93],
            "block_num": [1, 1, 1, 1],
            "par_num": [1, 1, 1, 1],
            "line_num": [1, 1, 1, 1],
        },
    )

    client = TestClient(app)

    # 1. Health endpoint
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["ocr_provider"] == "tesseract_ocr"
    assert h.json()["english_data_loaded"] is True

    # 2. Unauthorized without X-OCR-Service-Token
    unauth = client.post("/ocr/extract", files={"file": ("rx.png", _make_png(), "image/png")})
    assert unauth.status_code == 401

    # 3. Clear image succeeds with high confidence
    ok = client.post(
        "/ocr/extract",
        headers={"X-OCR-Service-Token": "unit-test-token"},
        files={"file": ("rx.png", _make_png(blur=False), "image/png")},
    )
    assert ok.status_code == 200, ok.text
    body = ok.json()
    assert body["provider_name"] == "tesseract_ocr"
    assert body["lines"][0]["text"] == "Tab Paracetamol 650 mg"
    assert body["lines"][0]["confidence"] > 0.85
    assert body["is_blurry"] is False

    # 4. Blurry image flags is_blurry=True and caps confidence <= 0.65
    blur = client.post(
        "/ocr/extract",
        headers={"X-OCR-Service-Token": "unit-test-token"},
        files={"file": ("blur.jpg", _make_png(blur=True), "image/jpeg")},
    )
    assert blur.status_code == 200
    assert blur.json()["is_blurry"] is True
    assert blur.json()["lines"][0]["confidence"] <= 0.65

    # 5. Scanned PDF rendered with PyMuPDF
    pdf = pymupdf.open()
    page = pdf.new_page(width=612, height=792)
    page.insert_image(pymupdf.Rect(30, 30, 560, 320), stream=_make_png(blur=False))
    pdf_bytes = pdf.tobytes()
    pdf.close()

    pdf_res = client.post(
        "/ocr/extract",
        headers={"X-OCR-Service-Token": "unit-test-token"},
        files={"file": ("rx.pdf", pdf_bytes, "application/pdf")},
    )
    assert pdf_res.status_code == 200
    assert pdf_res.json()["page_count"] == 1
    assert pdf_res.json()["lines"][0]["text"] == "Tab Paracetamol 650 mg"

    # 6. Invalid file returns 400 cleanly
    bad = client.post(
        "/ocr/extract",
        headers={"X-OCR-Service-Token": "unit-test-token"},
        files={"file": ("corrupt.png", b"not-an-image", "image/png")},
    )
    assert bad.status_code == 400
