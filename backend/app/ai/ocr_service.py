"""1. Prescription OCR Service.

Strictly extracts medicine-related lines from real uploaded documents
(PDF text, external Document Intelligence API when configured, or Windows Media OCR).
NEVER fabricates medicines and NEVER extracts personal/doctor/clinic details.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass
import io
import logging
import os
from pathlib import Path
import platform
import re
import subprocess
import tempfile
import time
from typing import List, Optional

from PIL import Image
import httpx
from pypdf import PdfReader

from app.core.config import get_settings

logger = logging.getLogger("pharmiq.ocr")


class OCRExtractionError(Exception):
    """Raised when an OCR provider is misconfigured or fails to process a document."""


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
    """Interface for OCR / Document Intelligence providers."""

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
    # Reject address+phone strings like "KPHB Colony, Hyderabad - 500072 | Ph: 040-2378 1234"
    if "ph:" in low or re.search(r"\b\d{6}\b", low):
        if not re.search(r"\b(?:tab|tablet|cap|capsule|syp|syrup|mg|mcg|ml)\b", low):
            return True
    return False


def _filter_prescription_lines(raw_text: str, default_conf: float) -> tuple[Optional[str], Optional[str], List[OCRLineResult]]:
    """Extract ONLY medicine lines, discarding patient/doctor/clinic/advice text."""
    lines: List[OCRLineResult] = []
    detached_quantities: List[int] = []

    line_no = 0
    for raw_ln in raw_text.splitlines():
        ln = raw_ln.strip()
        if not ln:
            continue

        # Capture standalone quantity column values e.g. "(Qty: 10)"
        qty_match = _DETACHED_QTY_RE.match(ln)
        if qty_match:
            detached_quantities.append(max(1, min(int(qty_match.group(1)), 500)))
            continue

        # Attach pure dosage-direction lines ("Take 1 tablet twice daily after food") to previous medicine
        if _INSTRUCTION_ONLY_RE.match(ln):
            if lines and not lines[-1].attached_instructions:
                lines[-1].attached_instructions = ln[:200]
            continue

        if _is_non_medicine_noise(ln):
            continue

        # Strip optional leading list numbering like "1." or "1)"
        ln = re.sub(r"^\d+[\.)]\s+", "", ln).strip()
        if not ln or _is_non_medicine_noise(ln):
            continue

        is_unclear = "??" in ln or "[unclear]" in ln.lower() or "illegible" in ln.lower()
        has_med_cue = bool(_MEDICINE_HINT_RE.search(ln))
        # Reject lines that have neither a medicine/strength cue nor unclear flag (prevents clinic taglines/names)
        if not has_med_cue and not is_unclear and "|" not in ln:
            continue

        line_no += 1
        conf = min(default_conf, 0.42) if is_unclear else default_conf
        cleaned = ln.replace("[UNCLEAR]", "").replace("[unclear]", "").strip()
        lines.append(
            OCRLineResult(
                line_number=line_no,
                raw_text=cleaned,
                confidence=conf,
                is_illegible=is_unclear,
            )
        )

    # Bind detached right-column quantities in sequence when counts match or fill missing inline quantities
    if detached_quantities and lines:
        qty_idx = 0
        for line in lines:
            if qty_idx >= len(detached_quantities):
                break
            if not re.search(r"\b\d+\s*(?:tabs|tablets|caps|capsules|bottles|units|strips)\b|qty\s*:", line.raw_text, flags=re.I):
                line.attached_quantity = detached_quantities[qty_idx]
                qty_idx += 1

    # Strictly return None for prescriber_name and prescribed_date to preserve privacy
    return None, None, lines


class ExternalDocumentIntelligenceProvider(DocumentIntelligenceProvider):
    """External Document Intelligence REST adapter (Azure Document Intelligence / compatible)."""

    PROVIDER_NAME = "external_document_intelligence"
    MODEL_VERSION = "prebuilt-read"

    def __init__(self, endpoint: str, api_key: str):
        self.endpoint = endpoint.rstrip("/")
        self.api_key = api_key

    def extract_document(self, file_bytes: bytes, filename: str, content_type: str) -> OCRDocumentResult:
        start = time.perf_counter()
        url = f"{self.endpoint}/documentintelligence/documentModels/prebuilt-read:analyze?api-version=2024-11-30"
        headers = {
            "Ocp-Apim-Subscription-Key": self.api_key,
            "Content-Type": content_type or "application/octet-stream",
        }
        logger.info(
            "OCR_START provider=%s ext=%s size_bytes=%d",
            self.PROVIDER_NAME,
            Path(filename or "").suffix.lower(),
            len(file_bytes),
        )
        try:
            with httpx.Client(timeout=30.0) as client:
                resp = client.post(url, headers=headers, content=file_bytes)
                if resp.status_code not in (200, 202):
                    raise OCRExtractionError(f"Document Intelligence API returned HTTP {resp.status_code}")

                if resp.status_code == 202:
                    op_url = resp.headers.get("Operation-Location")
                    if not op_url:
                        raise OCRExtractionError("Missing Operation-Location header from Document Intelligence API")
                    result_json = None
                    for _ in range(15):
                        time.sleep(1.0)
                        poll = client.get(op_url, headers={"Ocp-Apim-Subscription-Key": self.api_key})
                        data = poll.json()
                        if data.get("status") == "succeeded":
                            result_json = data.get("analyzeResult", {})
                            break
                        if data.get("status") == "failed":
                            raise OCRExtractionError("External OCR analysis failed")
                    if result_json is None:
                        raise OCRExtractionError("External OCR analysis timed out")
                else:
                    result_json = resp.json().get("analyzeResult", resp.json())
        except OCRExtractionError as exc:
            logger.error("OCR_FAILED provider=%s error=%s", self.PROVIDER_NAME, str(exc))
            raise
        except Exception as exc:
            logger.error("OCR_FAILED provider=%s error=%s", self.PROVIDER_NAME, str(exc))
            raise OCRExtractionError(f"External OCR connection failed: {exc}") from exc

        content_text = result_json.get("content", "")
        prescriber, rx_date, lines = _filter_prescription_lines(content_text, default_conf=0.88)
        elapsed = max(1, int((time.perf_counter() - start) * 1000))
        logger.info("OCR_COMPLETE provider=%s lines=%d processing_ms=%d", self.PROVIDER_NAME, len(lines), elapsed)
        return OCRDocumentResult(
            provider_name=self.PROVIDER_NAME,
            model_version=self.MODEL_VERSION,
            ocr_configured=True,
            prescriber_name=prescriber,
            prescribed_date=rx_date,
            lines=lines,
            processing_ms=elapsed,
        )


class LocalRealOCRProvider(DocumentIntelligenceProvider):
    """Reads real embedded text from PDFs/text uploads and runs Windows Media OCR on images.

    Never invents fake prescriptions if an image cannot be read.
    """

    PROVIDER_NAME = "local_document_ocr"
    MODEL_VERSION = "pypdf+winocr-1.0"

    def extract_document(self, file_bytes: bytes, filename: str, content_type: str) -> OCRDocumentResult:
        start = time.perf_counter()
        lower_name = (filename or "").lower()
        text_extracted = ""
        notice: Optional[str] = None
        ocr_configured = True
        conf = 0.85

        logger.info(
            "OCR_START provider=%s ext=%s content_type=%s size_bytes=%d",
            self.PROVIDER_NAME,
            Path(lower_name).suffix,
            content_type,
            len(file_bytes),
        )

        # 1. Explicit UTF-8 / RX_TEXT text payload (for text files or integration tests)
        try:
            decoded = file_bytes.decode("utf-8")
            if "RX_TEXT:" in decoded:
                text_extracted = decoded.split("RX_TEXT:", 1)[1].strip()
                conf = 0.90
            elif content_type.startswith("text/") or lower_name.endswith(".txt"):
                text_extracted = decoded.strip()
                conf = 0.88
        except UnicodeDecodeError:
            pass

        # 2. Digital PDF text extraction via pypdf
        if not text_extracted and (content_type == "application/pdf" or lower_name.endswith(".pdf")):
            try:
                reader = PdfReader(io.BytesIO(file_bytes))
                pages_text = [page.extract_text() or "" for page in reader.pages]
                text_extracted = "\n".join(pages_text).strip()
                conf = 0.87
                if not text_extracted:
                    notice = "This PDF appears to be a scanned image without selectable text. Configure Document Intelligence OCR or enter medicines manually."
            except Exception as exc:
                logger.warning("OCR_PDF_ERROR error=%s", str(exc))
                raise OCRExtractionError(f"Unable to read uploaded PDF file: {exc}") from exc

        # 3. Image OCR via Windows.Media.Ocr (when running on Windows)
        if not text_extracted and (
            content_type.startswith("image/")
            or lower_name.endswith((".png", ".jpg", ".jpeg", ".webp"))
        ):
            # Validate readable image bytes first
            try:
                Image.open(io.BytesIO(file_bytes)).verify()
            except Exception as exc:
                logger.warning("OCR_INVALID_IMAGE error=%s", str(exc))
                raise OCRExtractionError("Uploaded file is corrupted or not a valid JPG/PNG image.") from exc

            if platform.system() == "Windows":
                text_extracted, win_err = self._run_windows_ocr(file_bytes, Path(lower_name).suffix or ".png")
                conf = 0.78
                if win_err:
                    notice = win_err
                    ocr_configured = False
            else:
                text_extracted, linux_err = self._run_tesseract_ocr(file_bytes)
                conf = 0.78
                if linux_err:
                    notice = linux_err
                    ocr_configured = False

        prescriber, rx_date, lines = _filter_prescription_lines(text_extracted, default_conf=conf)
        if not lines and not notice:
            notice = "No medicine names were detected in this file. Please add medicines manually or re-upload a clearer prescription."

        elapsed = max(1, int((time.perf_counter() - start) * 1000))
        logger.info(
            "OCR_COMPLETE provider=%s medicine_lines=%d ocr_configured=%s processing_ms=%d",
            self.PROVIDER_NAME,
            len(lines),
            ocr_configured,
            elapsed,
        )
        return OCRDocumentResult(
            provider_name=self.PROVIDER_NAME,
            model_version=self.MODEL_VERSION,
            ocr_configured=ocr_configured,
            prescriber_name=prescriber,
            prescribed_date=rx_date,
            lines=lines,
            processing_ms=elapsed,
            notice=notice,
        )

    @staticmethod
    def _run_tesseract_ocr(file_bytes: bytes) -> tuple[str, Optional[str]]:
        import shutil

        if not shutil.which("tesseract"):
            return "", "External Document Intelligence credentials are not configured (DOCUMENT_INTELLIGENCE_ENDPOINT / DOCUMENT_INTELLIGENCE_API_KEY). Please configure credentials or add medicines manually."
        try:
            import pytesseract

            img = Image.open(io.BytesIO(file_bytes))
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGB")
            if img.width < 1200 and img.width > 0:
                scale = max(2, int(1200 / img.width))
                img = img.resize((img.width * scale, img.height * scale), Image.Resampling.LANCZOS)
            text = pytesseract.image_to_string(img)
            if not text.strip():
                return "", "Image OCR could not read text from this image. Please verify or enter medicines manually."
            return text.strip(), None
        except Exception as exc:
            logger.warning("TESSERACT_OCR_EXCEPTION err=%s", str(exc))
            return "", "Image OCR could not read text from this image. Please verify or enter medicines manually."

    @staticmethod
    def _run_windows_ocr(file_bytes: bytes, ext: str) -> tuple[str, Optional[str]]:
        tmp_path: Optional[str] = None
        try:
            normalized_bytes = file_bytes
            out_suffix = ".png"
            try:
                img = Image.open(io.BytesIO(file_bytes))
                if img.mode not in ("RGB", "RGBA"):
                    img = img.convert("RGB")
                if img.width < 1200 and img.width > 0:
                    scale = max(2, int(1200 / img.width))
                    img = img.resize((img.width * scale, img.height * scale), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                img.save(buf, format="PNG")
                normalized_bytes = buf.getvalue()
            except Exception:
                out_suffix = ext or ".png"

            with tempfile.NamedTemporaryFile(delete=False, suffix=out_suffix) as tf:
                tf.write(normalized_bytes)
                tmp_path = tf.name

            ps_script = f"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0]
function Await($WinRtTask, $ResultType) {{
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}}
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync("{tmp_path}")) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
if ($bitmap.BitmapPixelFormat -ne [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8) {{
  $bitmap = [Windows.Graphics.Imaging.SoftwareBitmap]::Convert($bitmap, [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8)
}}
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) {{
  $lang = [Windows.Globalization.Language]::new("en-US")
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
}}
$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
$result.Lines | ForEach-Object {{ $_.Text }}
"""
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_script],
                capture_output=True,
                text=True,
                timeout=20,
            )
            if proc.returncode != 0:
                logger.warning("WIN_OCR_SUBPROCESS_ERROR rc=%d err=%s", proc.returncode, (proc.stderr or "")[:200])
                return "", "Image OCR could not read text from this image. Please verify or enter medicines manually."
            return proc.stdout.strip(), None
        except Exception as exc:
            logger.warning("WIN_OCR_EXCEPTION err=%s", str(exc))
            return "", "Image OCR could not read text from this image. Please verify or enter medicines manually."
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass


def get_ocr_provider() -> DocumentIntelligenceProvider:
    """Return configured external OCR provider or real local document/OCR extractor."""
    settings = get_settings()
    endpoint = (settings.DOCUMENT_INTELLIGENCE_ENDPOINT or "").strip()
    api_key = (settings.DOCUMENT_INTELLIGENCE_API_KEY or "").strip()
    provider_cfg = (settings.OCR_PROVIDER or "").strip().lower()

    if endpoint or api_key:
        if not endpoint or not api_key:
            raise OCRExtractionError(
                "External Document Intelligence OCR is partially configured. Set both DOCUMENT_INTELLIGENCE_ENDPOINT and DOCUMENT_INTELLIGENCE_API_KEY."
            )
        return ExternalDocumentIntelligenceProvider(endpoint=endpoint, api_key=api_key)

    if provider_cfg in ("external", "external_document_intelligence", "azure", "document_intelligence"):
        raise OCRExtractionError(
            "OCR_PROVIDER is set to external Document Intelligence, but DOCUMENT_INTELLIGENCE_ENDPOINT / DOCUMENT_INTELLIGENCE_API_KEY are missing."
        )

    return LocalRealOCRProvider()
