"""Stateless Tesseract OCR engine with OpenCV/Pillow preprocessing and PyMuPDF PDF rendering."""

from dataclasses import dataclass
from functools import lru_cache
import io
import os
from pathlib import Path
import shutil
import time
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np
from PIL import Image, ImageOps
import pymupdf
import pytesseract
from pytesseract import Output

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".pdf"}
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_PDF_PAGES = 5
SHARPNESS_BLUR_THRESHOLD = 45.0


class OCRProcessingError(ValueError):
    """Raised when an uploaded document is invalid or OCR fails."""


@dataclass
class ExtractedOCRLine:
    line_number: int
    text: str
    confidence: float


@dataclass
class OCRServiceResult:
    provider_name: str
    model_version: str
    page_count: int
    sharpness_score: Optional[float]
    is_blurry: bool
    processing_ms: int
    lines: List[ExtractedOCRLine]


def configure_tesseract_cmd(explicit_cmd: str = "") -> Optional[str]:
    """Configure pytesseract executable path when explicitly provided or present on PATH."""
    cmd = (explicit_cmd or os.getenv("TESSERACT_CMD", "")).strip()
    if cmd and Path(cmd).exists():
        pytesseract.pytesseract.tesseract_cmd = cmd
        return cmd
    found = shutil.which("tesseract")
    if found:
        pytesseract.pytesseract.tesseract_cmd = found
        return found
    return None


@lru_cache(maxsize=1)
def get_tesseract_info() -> Tuple[bool, str, List[str]]:
    """Return cached (available, version_string, installed_languages)."""
    if not configure_tesseract_cmd():
        return False, "unavailable", []
    try:
        ver = str(pytesseract.get_tesseract_version())
        langs = pytesseract.get_languages(config="")
        return True, ver, langs
    except Exception:
        return False, "unavailable", []


def warmup_ocr_engine() -> None:
    """Warm up Tesseract LSTM English language data once on container startup."""
    if not configure_tesseract_cmd():
        return
    try:
        blank = np.full((48, 160), 255, dtype=np.uint8)
        pytesseract.image_to_string(blank, lang="eng", config="--oem 3 --psm 6")
        get_tesseract_info()
    except Exception:
        pass


def preprocess_image_bytes(image_bytes: bytes) -> Tuple[List[np.ndarray], float, bool]:
    """Validate and preprocess image bytes using Pillow + OpenCV for Tesseract OCR.

    Returns (candidate_images, sharpness_score, is_blurry).
    """
    try:
        with Image.open(io.BytesIO(image_bytes)) as verify_img:
            verify_img.verify()
    except Exception as exc:
        raise OCRProcessingError("Uploaded file is corrupted or not a valid image.") from exc

    with Image.open(io.BytesIO(image_bytes)) as raw_img:
        oriented = ImageOps.exif_transpose(raw_img)
        if oriented.mode == "RGBA":
            bg = Image.new("RGB", oriented.size, (255, 255, 255))
            bg.paste(oriented, mask=oriented.split()[3])
            rgb_img = bg
        else:
            rgb_img = oriented.convert("RGB")
        rgb_arr = np.array(rgb_img)

    height, width = rgb_arr.shape[:2]
    if width <= 0 or height <= 0:
        raise OCRProcessingError("Uploaded image has invalid dimensions.")

    if width < 1200:
        scale = min(2.5, 1400.0 / float(width))
        new_w = min(2600, int(round(width * scale)))
        new_h = min(2600, int(round(height * scale)))
        rgb_arr = cv2.resize(rgb_arr, (new_w, new_h), interpolation=cv2.INTER_CUBIC)
    elif max(width, height) > 2600:
        scale = 2600.0 / float(max(width, height))
        rgb_arr = cv2.resize(
            rgb_arr,
            (int(round(width * scale)), int(round(height * scale))),
            interpolation=cv2.INTER_AREA,
        )

    gray = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2GRAY)
    sharpness = _measure_text_sharpness(gray)
    is_blurry = sharpness < SHARPNESS_BLUR_THRESHOLD

    denoised = cv2.bilateralFilter(gray, d=5, sigmaColor=45, sigmaSpace=45) if sharpness < 140.0 else cv2.GaussianBlur(gray, (3, 3), 0)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(denoised)

    # Apply mild unsharp masking to recover edge clarity on soft/blurry camera captures
    blurred = cv2.GaussianBlur(clahe, (0, 0), 1.8)
    sharpened = cv2.addWeighted(clahe, 1.55 if sharpness < 140.0 else 1.2, blurred, -0.55 if sharpness < 140.0 else -0.2, 0)

    _, otsu_bin = cv2.threshold(sharpened, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return [sharpened, otsu_bin], round(sharpness, 2), is_blurry


def _measure_text_sharpness(gray: np.ndarray) -> float:
    """Measure Laplacian sharpness around non-background ink strokes so wide white margins don't skew blur detection."""
    lap = cv2.Laplacian(gray, cv2.CV_64F)
    ink_mask = gray < 235
    if np.any(ink_mask):
        ys, xs = np.where(ink_mask)
        y0, y1 = max(0, int(ys.min()) - 12), min(gray.shape[0], int(ys.max()) + 13)
        x0, x1 = max(0, int(xs.min()) - 12), min(gray.shape[1], int(xs.max()) + 13)
        roi_lap = lap[y0:y1, x0:x1]
        if roi_lap.size > 0:
            return float(roi_lap.var())
    return float(lap.var())


def _run_tesseract_data(image_arr: np.ndarray, psm: int = 6) -> Tuple[List[ExtractedOCRLine], float]:
    """Run pytesseract word-level OCR and group words into confidence-scored lines."""
    data = pytesseract.image_to_data(
        image_arr,
        lang="eng",
        config=f"--oem 3 --psm {psm}",
        output_type=Output.DICT,
    )
    grouped: Dict[Tuple[int, int, int], List[Tuple[str, float]]] = {}
    n_boxes = len(data.get("text", []))
    for idx in range(n_boxes):
        word = (data["text"][idx] or "").strip()
        if not word:
            continue
        try:
            raw_conf = float(data["conf"][idx])
        except (TypeError, ValueError):
            raw_conf = -1.0
        conf = max(0.0, min(1.0, raw_conf / 100.0)) if raw_conf >= 0 else 0.55
        key = (
            int(data["block_num"][idx]),
            int(data["par_num"][idx]),
            int(data["line_num"][idx]),
        )
        grouped.setdefault(key, []).append((word, conf))

    lines: List[ExtractedOCRLine] = []
    all_confs: List[float] = []
    for line_idx, key in enumerate(sorted(grouped.keys()), start=1):
        tokens = grouped[key]
        text = " ".join(w for w, _ in tokens).strip()
        if not text:
            continue
        mean_conf = sum(c for _, c in tokens) / len(tokens)
        all_confs.append(mean_conf)
        lines.append(
            ExtractedOCRLine(
                line_number=line_idx,
                text=text,
                confidence=round(mean_conf, 3),
            )
        )
    avg_conf = (sum(all_confs) / len(all_confs)) if all_confs else 0.0
    return lines, avg_conf


def extract_lines_from_image_bytes(image_bytes: bytes) -> Tuple[List[ExtractedOCRLine], float, bool]:
    """Preprocess image bytes and return best Tesseract OCR lines + sharpness diagnostics."""
    if not configure_tesseract_cmd():
        raise OCRProcessingError("Tesseract OCR binary is not installed in the OCR runtime.")

    candidates, sharpness, is_blurry = preprocess_image_bytes(image_bytes)
    best_lines, best_conf = _run_tesseract_data(candidates[0], psm=6)
    best_score = len(best_lines) * (best_conf + 0.1)

    if best_conf < 0.72 or len(best_lines) < 2:
        for alt_img, alt_psm in ((candidates[1], 6), (candidates[0], 4)):
            alt_lines, alt_conf = _run_tesseract_data(alt_img, psm=alt_psm)
            alt_score = len(alt_lines) * (alt_conf + 0.1)
            if alt_score > best_score and alt_lines:
                best_lines, best_conf, best_score = alt_lines, alt_conf, alt_score

    if is_blurry:
        for ln in best_lines:
            ln.confidence = round(min(ln.confidence, 0.65), 3)

    return best_lines, sharpness, is_blurry


def extract_document_with_tesseract(file_bytes: bytes, filename: str, content_type: str = "") -> OCRServiceResult:
    """Extract medicine-ready OCR lines from JPG, JPEG, PNG, WEBP, or PDF files."""
    start = time.perf_counter()
    if not file_bytes:
        raise OCRProcessingError("Uploaded file is empty.")
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        raise OCRProcessingError("Uploaded file exceeds maximum allowed size of 10 MB.")

    ext = Path(filename or "").suffix.lower()
    ct = (content_type or "").lower()
    if ext and ext not in ALLOWED_EXTENSIONS:
        raise OCRProcessingError(f"Unsupported file extension '{ext}'. Allowed: JPG, JPEG, PNG, WEBP, PDF.")

    is_pdf = ext == ".pdf" or ct == "application/pdf" or file_bytes[:4] == b"%PDF"
    collected: List[ExtractedOCRLine] = []
    sharpness_samples: List[float] = []
    any_blurry = False
    page_count = 1
    line_seq = 0

    if is_pdf:
        try:
            doc = pymupdf.open(stream=file_bytes, filetype="pdf")
        except Exception as exc:
            raise OCRProcessingError("Uploaded PDF file is corrupted or unreadable.") from exc

        try:
            if doc.page_count == 0:
                raise OCRProcessingError("Uploaded PDF contains zero pages.")
            page_count = min(doc.page_count, MAX_PDF_PAGES)
            matrix = pymupdf.Matrix(220.0 / 72.0, 220.0 / 72.0)

            for page_idx in range(page_count):
                page = doc.load_page(page_idx)
                selectable = (page.get_text("text") or "").strip()
                if len(selectable) >= 20:
                    for raw_ln in selectable.splitlines():
                        cleaned = raw_ln.strip()
                        if cleaned:
                            line_seq += 1
                            collected.append(
                                ExtractedOCRLine(line_number=line_seq, text=cleaned, confidence=0.90)
                            )
                else:
                    pix = page.get_pixmap(matrix=matrix, alpha=False)
                    png_bytes = pix.tobytes("png")
                    page_lines, page_sharpness, page_blurry = extract_lines_from_image_bytes(png_bytes)
                    sharpness_samples.append(page_sharpness)
                    any_blurry = any_blurry or page_blurry
                    for pl in page_lines:
                        line_seq += 1
                        collected.append(
                            ExtractedOCRLine(
                                line_number=line_seq,
                                text=pl.text,
                                confidence=pl.confidence,
                            )
                        )
        finally:
            doc.close()
    else:
        img_lines, sharpness, is_blurry = extract_lines_from_image_bytes(file_bytes)
        sharpness_samples.append(sharpness)
        any_blurry = is_blurry
        collected = img_lines

    available, tesseract_ver, _ = get_tesseract_info()
    model_version = f"tesseract-ocr-{tesseract_ver}-eng" if available else "pymupdf-text"
    elapsed = max(1, int((time.perf_counter() - start) * 1000))
    avg_sharpness = round(sum(sharpness_samples) / len(sharpness_samples), 2) if sharpness_samples else None

    return OCRServiceResult(
        provider_name="tesseract_ocr",
        model_version=model_version,
        page_count=page_count,
        sharpness_score=avg_sharpness,
        is_blurry=any_blurry,
        processing_ms=elapsed,
        lines=collected,
    )
