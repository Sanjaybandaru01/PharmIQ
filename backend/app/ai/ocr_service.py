"""1. Prescription OCR Service powered by Tesseract OCR.

Supports:
- Direct Tesseract OCR with Pillow + OpenCV preprocessing and PyMuPDF PDF rendering (local/Docker).
- Private Dockerized Tesseract OCR microservice over authenticated HTTPS (Vercel Serverless).
- Selectable text extraction from digital PDFs and explicit RX_TEXT integration payloads.

Strictly filters out personal, doctor, hospital, date, and general advice text.
Never fabricates medicines and never requires Azure Document Intelligence credentials.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass
import io
import logging
import os
from pathlib import Path
import re
import shutil
import time
from typing import Dict, List, Optional, Tuple

import httpx
from PIL import Image, ImageOps
from pypdf import PdfReader

from app.core.config import get_settings

logger = logging.getLogger("pharmiq.ocr")

MAX_OCR_FILE_BYTES = 10 * 1024 * 1024
SHARPNESS_BLUR_THRESHOLD = 45.0


class OCRExtractionError(Exception):
    """Raised when an OCR engine is unavailable, misconfigured, or fails to process a document."""


@dataclass
class OCRLineResult:
    line_number: int
    raw_text: str
    confidence: float
    is_illegible: bool = False
    attached_quantity: Optional[int] = None
    attached_instructions: Optional[str] = None


@dataclass
class OCRDocumentResult:
    provider_name: str
    model_version: str
    ocr_configured: bool
    prescriber_name: Optional[str]
    prescribed_date: Optional[str]
    lines: List[OCRLineResult]
    processing_ms: int
    notice: Optional[str] = None


class DocumentIntelligenceProvider(ABC):
    """Interface for prescription OCR providers."""

    @abstractmethod
    def extract_document(self, file_bytes: bytes, filename: str, content_type: str) -> OCRDocumentResult:
        """Extract medicine-related text lines from prescription image or PDF bytes."""


_NON_MEDICINE_PREFIXES = (
    r"^(?:dr\.?|doctor|prof\.?)\b",
    r"^(?:patient|pt\.?\s*name|name\s*:|mr\.|mrs\.|ms\.)",
    r"^(?:age|gender|sex|dob|birth|weight|wt|height|ht|bp|pulse|temp|spo2)\b",
    r"^(?:clinic|hospital|medical\s+cent(?:re|er)|nursing\s+home|polyclinic|healthcare|diagnostics)\b",
    r"^(?:reg\.?\s*(?:no|number|id)|kmc|mci|nmc|licence|license|uhid|op\s*no|ip\s*no)\b",
    r"^(?:address|addr|road|street|sector|phase|pin|pincode|city|state|kphb|colony)\b",
    r"^(?:tel|phone|ph\.?|mob|mobile|contact|email|e-mail|www\.|http)\b",
    r"^(?:date|dt\.?|time|follow\s*-?\s*up|review\s+after|next\s+visit|diagnosis|c/o|chief\s+complaint|advice|notes?)\b",
    r"^(?:signature|signed|stamp|seal|rx|prescription|medicine\s+list)\s*:?$",
    r"^(?:your\s+health|drink\s+plenty)\b",
)

_NON_MEDICINE_KEYWORDS = (
    "hospital",
    "clinic",
    "priority",
    "mbbs",
    "general medicine",
    "reg no",
    "reg. no",
    "patient name",
    "age / gender",
    "signature",
    "follow up",
    "drink plenty",
    "colony",
    "hyderabad",
    "bengaluru",
    "years /",
    "male",
    "female",
    "ph:",
)

_MEDICINE_HINT_RE = re.compile(
    r"(?:\b(?:tab|tablet|tablets|cap|capsule|capsules|syp|syrup|susp|suspension|inj|injection|inh|inhaler|drop|drops|cream|gel|ointment|powder|sachet|spray|solution|lotion)\b"
    r"|\b\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu|%)\b"
    r"|\[unclear\]|\?\?|illegible)",
    flags=re.I,
)

_DETACHED_QTY_RE = re.compile(r"^\(?\s*(?:qty|quantity)\s*[:\-]?\s*(\d{1,3})\s*\)?$", flags=re.I)
_INSTRUCTION_ONLY_RE = re.compile(
    r"^(?:take|apply|use|instill|inhale|chew|swallow)\s+\d*\s*(?:tablet|tablets|cap|capsule|capsules|drop|drops|ml|puff|puffs)?\b",
    flags=re.I,
)


def _is_non_medicine_noise(ln: str) -> bool:
    low = ln.strip().lstrip("•*- ").strip().lower()
    if len(low) < 2:
        return True
    for pat in _NON_MEDICINE_PREFIXES:
        if re.match(pat, low, flags=re.I):
            return True
    if re.match(r"^(?:date\s*:?\s*)?\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$", low):
        return True
    if re.match(r"^[\+\d\s\-()]{7,20}$", low):
        return True
    if re.match(r"^\d+[\.)]?$", low):
        return True
    if re.match(r"^(?:medicine|drug|brand)\s*[|,]\s*(?:strength|dose|form)", low):
        return True
    if any(kw in low for kw in _NON_MEDICINE_KEYWORDS) and not _MEDICINE_HINT_RE.search(low):
        return True
    if "ph:" in low or re.search(r"\b\d{6}\b", low):
        if not re.search(r"\b(?:tab|tablet|cap|capsule|syp|syrup|mg|mcg|ml)\b", low):
            return True
    return False


def _filter_scored_lines(scored_lines: List[Tuple[str, float]]) -> tuple[Optional[str], Optional[str], List[OCRLineResult]]:
    """Extract ONLY medicine lines from confidence-scored text lines, discarding non-medicine text."""
    lines: List[OCRLineResult] = []
    detached_quantities: List[int] = []

    line_no = 0
    for raw_ln, raw_conf in scored_lines:
        ln = (raw_ln or "").strip()
        if not ln:
            continue

        qty_match = _DETACHED_QTY_RE.match(ln)
        if qty_match:
            detached_quantities.append(max(1, min(int(qty_match.group(1)), 500)))
            continue

        if _INSTRUCTION_ONLY_RE.match(ln):
            if lines and not lines[-1].attached_instructions:
                lines[-1].attached_instructions = ln[:200]
            continue

        if _is_non_medicine_noise(ln):
            continue

        ln = re.sub(r"^\d+[\.)]\s+", "", ln).strip()
        if not ln or _is_non_medicine_noise(ln):
            continue

        is_unclear = "??" in ln or "[unclear]" in ln.lower() or "illegible" in ln.lower()
        has_med_cue = bool(_MEDICINE_HINT_RE.search(ln))
        if not has_med_cue and not is_unclear and "|" not in ln:
            continue

        line_no += 1
        conf = max(0.0, min(1.0, float(raw_conf)))
        if is_unclear:
            conf = min(conf, 0.42)
        cleaned = ln.replace("[UNCLEAR]", "").replace("[unclear]", "").strip()
        lines.append(
            OCRLineResult(
                line_number=line_no,
                raw_text=cleaned,
                confidence=round(conf, 3),
                is_illegible=is_unclear,
            )
        )

    if detached_quantities and lines:
        qty_idx = 0
        for line in lines:
            if qty_idx >= len(detached_quantities):
                break
            if not re.search(r"\b\d+\s*(?:tabs|tablets|caps|capsules|bottles|units|strips)\b|qty\s*:", line.raw_text, flags=re.I):
                line.attached_quantity = detached_quantities[qty_idx]
                qty_idx += 1

    return None, None, lines


def _filter_prescription_lines(raw_text: str, default_conf: float) -> tuple[Optional[str], Optional[str], List[OCRLineResult]]:
    """Extract ONLY medicine lines from plain OCR text, assigning default_conf per line."""
    scored = [(ln, default_conf) for ln in raw_text.splitlines()]
    return _filter_scored_lines(scored)


def _find_tesseract_cmd(explicit_cmd: str = "") -> Optional[str]:
    cmd = (explicit_cmd or os.getenv("TESSERACT_CMD", "")).strip()
    if cmd and Path(cmd).exists():
        return cmd
    return shutil.which("tesseract")


def is_tesseract_ready(explicit_cmd: str = "") -> bool:
    """Return True if native tesseract executable is present on this host."""
    return bool(_find_tesseract_cmd(explicit_cmd))


class TesseractOCRProvider(DocumentIntelligenceProvider):
    """Primary PHARMIQ OCR provider using Tesseract OCR + OpenCV/Pillow + PyMuPDF."""

    PROVIDER_NAME = "tesseract_ocr"
    MODEL_VERSION = "tesseract-eng"

    def __init__(self, service_url: str = "", service_token: str = "", tesseract_cmd: str = ""):
        self.service_url = service_url.strip().rstrip("/")
        self.service_token = service_token.strip()
        self.tesseract_cmd = tesseract_cmd.strip()

    def extract_document(self, file_bytes: bytes, filename: str, content_type: str) -> OCRDocumentResult:
        start = time.perf_counter()
        lower_name = (filename or "").lower()
        ct = (content_type or "").lower()

        if not file_bytes:
            raise OCRExtractionError("Uploaded file is empty.")
        if len(file_bytes) > MAX_OCR_FILE_BYTES:
            raise OCRExtractionError("Uploaded file exceeds maximum allowed size of 10 MB.")

        logger.info(
            "OCR_START provider=%s ext=%s content_type=%s size_bytes=%d remote=%s",
            self.PROVIDER_NAME,
            Path(lower_name).suffix,
            content_type,
            len(file_bytes),
            bool(self.service_url),
        )

        # 1. Explicit UTF-8 / RX_TEXT text payload (plain text files or deterministic integration payloads)
        try:
            decoded = file_bytes.decode("utf-8")
            if "RX_TEXT:" in decoded:
                text_payload = decoded.split("RX_TEXT:", 1)[1].strip()
                prescriber, rx_date, lines = _filter_prescription_lines(text_payload, default_conf=0.90)
                elapsed = max(1, int((time.perf_counter() - start) * 1000))
                return OCRDocumentResult(
                    provider_name=self.PROVIDER_NAME,
                    model_version="tesseract-text-payload",
                    ocr_configured=True,
                    prescriber_name=prescriber,
                    prescribed_date=rx_date,
                    lines=lines,
                    processing_ms=elapsed,
                    notice=None if lines else "No medicine names were detected in this file. Please add medicines manually or re-upload a clearer prescription.",
                )
            if ct.startswith("text/") or lower_name.endswith(".txt"):
                prescriber, rx_date, lines = _filter_prescription_lines(decoded.strip(), default_conf=0.88)
                elapsed = max(1, int((time.perf_counter() - start) * 1000))
                return OCRDocumentResult(
                    provider_name=self.PROVIDER_NAME,
                    model_version="tesseract-text",
                    ocr_configured=True,
                    prescriber_name=prescriber,
                    prescribed_date=rx_date,
                    lines=lines,
                    processing_ms=elapsed,
                    notice=None if lines else "No medicine names were detected in this file. Please add medicines manually or re-upload a clearer prescription.",
                )
        except UnicodeDecodeError:
            pass

        is_pdf = ct == "application/pdf" or lower_name.endswith(".pdf") or file_bytes[:4] == b"%PDF"
        is_image = (
            ct.startswith("image/")
            or lower_name.endswith((".jpg", ".jpeg", ".png", ".webp"))
        )

        if not is_pdf and not is_image:
            raise OCRExtractionError("Unsupported file format. Please upload JPG, JPEG, PNG, WEBP, or PDF.")

        # Validate file header integrity before calling local or remote Tesseract OCR
        if is_image:
            try:
                with Image.open(io.BytesIO(file_bytes)) as img_check:
                    img_check.verify()
            except Exception as exc:
                logger.warning("OCR_INVALID_IMAGE error=%s", str(exc))
                raise OCRExtractionError("Uploaded file is corrupted or not a valid JPG/PNG image.") from exc

        # 2. Digital PDF fast-path via pypdf (when PDF contains selectable text)
        if is_pdf:
            digital_text = self._try_extract_digital_pdf(file_bytes)
            if len(digital_text.strip()) >= 20:
                prescriber, rx_date, lines = _filter_prescription_lines(digital_text, default_conf=0.90)
                elapsed = max(1, int((time.perf_counter() - start) * 1000))
                logger.info("OCR_COMPLETE provider=%s mode=pdf_text lines=%d ms=%d", self.PROVIDER_NAME, len(lines), elapsed)
                return OCRDocumentResult(
                    provider_name=self.PROVIDER_NAME,
                    model_version="tesseract-ocr+pypdf",
                    ocr_configured=True,
                    prescriber_name=prescriber,
                    prescribed_date=rx_date,
                    lines=lines,
                    processing_ms=elapsed,
                    notice=None if lines else "No medicine names were detected in this PDF. Please add medicines manually or re-upload a clearer prescription.",
                )

        # 3. Private Dockerized Tesseract OCR microservice when OCR_SERVICE_URL is set
        if self.service_url:
            scored_lines, model_ver, is_blurry = self._call_remote_tesseract_service(
                file_bytes=file_bytes,
                filename=filename or ("prescription.pdf" if is_pdf else "prescription.png"),
                content_type=content_type or ("application/pdf" if is_pdf else "image/png"),
            )
            prescriber, rx_date, lines = _filter_scored_lines(scored_lines)
            notice: Optional[str] = None
            if is_blurry:
                notice = "Uploaded image appears blurry. Uncertain medicines are marked Needs verification."
            elif not lines:
                notice = "No medicine names were detected by Tesseract OCR. Please add medicines manually or upload a clearer prescription."
            elapsed = max(1, int((time.perf_counter() - start) * 1000))
            logger.info(
                "OCR_COMPLETE provider=%s mode=remote_docker lines=%d blurry=%s ms=%d",
                self.PROVIDER_NAME,
                len(lines),
                is_blurry,
                elapsed,
            )
            return OCRDocumentResult(
                provider_name=self.PROVIDER_NAME,
                model_version=model_ver or self.MODEL_VERSION,
                ocr_configured=True,
                prescriber_name=prescriber,
                prescribed_date=rx_date,
                lines=lines,
                processing_ms=elapsed,
                notice=notice,
            )

        # 4. Local Tesseract OCR + OpenCV/Pillow + PyMuPDF
        scored_lines, model_ver, is_blurry = self._run_local_tesseract(file_bytes, is_pdf=is_pdf)
        prescriber, rx_date, lines = _filter_scored_lines(scored_lines)
        notice = None
        if is_blurry:
            notice = "Uploaded image appears blurry. Uncertain medicines are marked Needs verification."
        elif not lines:
            notice = "No medicine names were detected by Tesseract OCR. Please add medicines manually or upload a clearer prescription."
        elapsed = max(1, int((time.perf_counter() - start) * 1000))
        logger.info(
            "OCR_COMPLETE provider=%s mode=local lines=%d blurry=%s ms=%d",
            self.PROVIDER_NAME,
            len(lines),
            is_blurry,
            elapsed,
        )
        return OCRDocumentResult(
            provider_name=self.PROVIDER_NAME,
            model_version=model_ver or self.MODEL_VERSION,
            ocr_configured=True,
            prescriber_name=prescriber,
            prescribed_date=rx_date,
            lines=lines,
            processing_ms=elapsed,
            notice=notice,
        )

    @staticmethod
    def _try_extract_digital_pdf(file_bytes: bytes) -> str:
        try:
            reader = PdfReader(io.BytesIO(file_bytes))
            if len(reader.pages) == 0:
                raise OCRExtractionError("Uploaded PDF contains zero pages.")
            return "\n".join(page.extract_text() or "" for page in reader.pages).strip()
        except OCRExtractionError:
            raise
        except Exception as exc:
            logger.warning("OCR_PDF_READ_ERROR error=%s", str(exc))
            raise OCRExtractionError("Unable to read uploaded PDF file.") from exc

    def _call_remote_tesseract_service(
        self,
        *,
        file_bytes: bytes,
        filename: str,
        content_type: str,
    ) -> Tuple[List[Tuple[str, float]], str, bool]:
        if not self.service_token:
            raise OCRExtractionError(
                "Private OCR service token is not configured on backend."
            )
        endpoint = f"{self.service_url}/ocr/extract"
        try:
            with httpx.Client(timeout=45.0) as client:
                resp = client.post(
                    endpoint,
                    headers={"X-OCR-Service-Token": self.service_token},
                    files={"file": (filename, file_bytes, content_type)},
                )
        except Exception as exc:
            logger.error("OCR_SERVICE_UNREACHABLE error=%s", str(exc))
            raise OCRExtractionError(
                "Tesseract OCR service is temporarily unreachable. Please retry or enter medicines manually."
            ) from exc

        if resp.status_code == 400:
            err_msg = "Uploaded prescription document could not be processed by Tesseract OCR."
            try:
                detail = resp.json().get("detail") or {}
                if isinstance(detail, dict) and detail.get("message"):
                    err_msg = str(detail["message"])
            except Exception:
                pass
            raise OCRExtractionError(err_msg)

        if resp.status_code != 200:
            logger.error("OCR_SERVICE_HTTP_ERROR status=%d", resp.status_code)
            raise OCRExtractionError(
                f"Tesseract OCR service failed (HTTP {resp.status_code}). Please retry or enter medicines manually."
            )

        try:
            payload = resp.json()
            raw_lines = payload.get("lines") or []
            scored: List[Tuple[str, float]] = [
                (str(item.get("text", "")), float(item.get("confidence", 0.78)))
                for item in raw_lines
                if str(item.get("text", "")).strip()
            ]
            return (
                scored,
                str(payload.get("model_version") or self.MODEL_VERSION),
                bool(payload.get("is_blurry", False)),
            )
        except Exception as exc:
            logger.error("OCR_SERVICE_INVALID_RESPONSE error=%s", str(exc))
            raise OCRExtractionError("Received invalid response from Tesseract OCR service.") from exc

    def _run_local_tesseract(self, file_bytes: bytes, *, is_pdf: bool) -> Tuple[List[Tuple[str, float]], str, bool]:
        cmd = _find_tesseract_cmd(self.tesseract_cmd)
        if not cmd:
            raise OCRExtractionError(
                "Tesseract OCR binary is unavailable in this runtime. Configure OCR_SERVICE_URL or install tesseract-ocr."
            )

        try:
            import pytesseract
            from pytesseract import Output
        except ImportError as exc:
            raise OCRExtractionError("pytesseract package is not installed.") from exc

        pytesseract.pytesseract.tesseract_cmd = cmd

        image_pages: List[bytes] = []
        if is_pdf:
            try:
                import pymupdf
            except ImportError as exc:
                raise OCRExtractionError(
                    "Scanned PDF requires PyMuPDF or the Dockerized Tesseract OCR service."
                ) from exc
            doc = pymupdf.open(stream=file_bytes, filetype="pdf")
            try:
                matrix = pymupdf.Matrix(300.0 / 72.0, 300.0 / 72.0)
                for idx in range(min(doc.page_count, 8)):
                    page = doc.load_page(idx)
                    pix = page.get_pixmap(matrix=matrix, alpha=False)
                    image_pages.append(pix.tobytes("png"))
            finally:
                doc.close()
        else:
            image_pages.append(file_bytes)

        all_lines: List[Tuple[str, float]] = []
        any_blurry = False
        for img_bytes in image_pages:
            lines_page, page_blurry = self._ocr_single_image_local(img_bytes, pytesseract, Output)
            any_blurry = any_blurry or page_blurry
            all_lines.extend(lines_page)

        try:
            ver = str(pytesseract.get_tesseract_version())
        except Exception:
            ver = "local"
        return all_lines, f"tesseract-ocr-{ver}-eng", any_blurry

    @staticmethod
    def _ocr_single_image_local(image_bytes: bytes, pytesseract, Output) -> Tuple[List[Tuple[str, float]], bool]:
        with Image.open(io.BytesIO(image_bytes)) as raw_img:
            oriented = ImageOps.exif_transpose(raw_img)
            if oriented.mode == "RGBA":
                bg = Image.new("RGB", oriented.size, (255, 255, 255))
                bg.paste(oriented, mask=oriented.split()[3])
                rgb_img = bg
            else:
                rgb_img = oriented.convert("RGB")

        is_blurry = False
        candidates: List[object] = []

        try:
            import cv2
            import numpy as np

            rgb_arr = np.array(rgb_img)
            h, w = rgb_arr.shape[:2]
            if w < 1400 and w > 0:
                scale = min(3.0, 1800.0 / float(w))
                rgb_arr = cv2.resize(
                    rgb_arr,
                    (min(3200, int(round(w * scale))), min(3200, int(round(h * scale)))),
                    interpolation=cv2.INTER_CUBIC,
                )
            gray = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2GRAY)
            lap = cv2.Laplacian(gray, cv2.CV_64F)
            ink_mask = gray < 235
            if np.any(ink_mask):
                ys, xs = np.where(ink_mask)
                roi_lap = lap[
                    max(0, int(ys.min()) - 12) : min(gray.shape[0], int(ys.max()) + 13),
                    max(0, int(xs.min()) - 12) : min(gray.shape[1], int(xs.max()) + 13),
                ]
                sharpness = float(roi_lap.var()) if roi_lap.size > 0 else float(lap.var())
            else:
                sharpness = float(lap.var())
            is_blurry = sharpness < SHARPNESS_BLUR_THRESHOLD

            denoised = cv2.bilateralFilter(gray, d=5, sigmaColor=50, sigmaSpace=50)
            clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(denoised)
            blurred = cv2.GaussianBlur(clahe, (0, 0), 1.8)
            sharpened = cv2.addWeighted(
                clahe,
                1.55 if sharpness < 140.0 else 1.2,
                blurred,
                -0.55 if sharpness < 140.0 else -0.2,
                0,
            )
            _, otsu_bin = cv2.threshold(sharpened, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            candidates = [sharpened, otsu_bin]
        except ImportError:
            # Pillow fallback preprocessing if OpenCV is absent
            if rgb_img.width < 1400 and rgb_img.width > 0:
                scale = max(2, int(1600 / rgb_img.width))
                rgb_img = rgb_img.resize((rgb_img.width * scale, rgb_img.height * scale), Image.Resampling.LANCZOS)
            candidates = [rgb_img.convert("L")]

        def _extract_data(target_img, psm: int) -> Tuple[List[Tuple[str, float]], float]:
            data = pytesseract.image_to_data(
                target_img,
                lang="eng",
                config=f"--oem 3 --psm {psm}",
                output_type=Output.DICT,
            )
            grouped: Dict[Tuple[int, int, int], List[Tuple[str, float]]] = {}
            for idx in range(len(data.get("text", []))):
                word = (data["text"][idx] or "").strip()
                if not word:
                    continue
                try:
                    raw_c = float(data["conf"][idx])
                except (TypeError, ValueError):
                    raw_c = -1.0
                c = max(0.0, min(1.0, raw_c / 100.0)) if raw_c >= 0 else 0.55
                key = (int(data["block_num"][idx]), int(data["par_num"][idx]), int(data["line_num"][idx]))
                grouped.setdefault(key, []).append((word, c))
            out_lines: List[Tuple[str, float]] = []
            confs: List[float] = []
            for key in sorted(grouped.keys()):
                toks = grouped[key]
                txt = " ".join(w for w, _ in toks).strip()
                if txt:
                    mean_c = sum(c for _, c in toks) / len(toks)
                    confs.append(mean_c)
                    out_lines.append((txt, round(mean_c, 3)))
            return out_lines, ((sum(confs) / len(confs)) if confs else 0.0)

        best_lines, best_conf = _extract_data(candidates[0], psm=6)
        best_score = len(best_lines) * (best_conf + 0.1)
        if (best_conf < 0.72 or len(best_lines) < 2) and len(candidates) > 1:
            for alt_img, alt_psm in ((candidates[1], 6), (candidates[0], 4)):
                alt_lines, alt_conf = _extract_data(alt_img, psm=alt_psm)
                alt_score = len(alt_lines) * (alt_conf + 0.1)
                if alt_score > best_score and alt_lines:
                    best_lines, best_conf, best_score = alt_lines, alt_conf, alt_score

        if is_blurry:
            best_lines = [(t, round(min(c, 0.65), 3)) for t, c in best_lines]
        return best_lines, is_blurry


def get_ocr_provider() -> DocumentIntelligenceProvider:
    """Return the configured Tesseract OCR provider (local or remote Docker microservice)."""
    settings = get_settings()
    return TesseractOCRProvider(
        service_url=settings.OCR_SERVICE_URL,
        service_token=settings.OCR_SERVICE_TOKEN,
        tesseract_cmd=settings.TESSERACT_CMD,
    )
