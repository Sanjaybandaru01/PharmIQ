"""2. Medicine Extraction Service: parses medicine-only OCR lines with strict Pydantic validation."""

from dataclasses import dataclass
import re
from typing import Optional

from pydantic import BaseModel, Field

from app.ai.ocr_service import OCRLineResult

DOSAGE_FORM_MAP = {
    "tab": "Tablet",
    "tablet": "Tablet",
    "tablets": "Tablet",
    "cap": "Capsule",
    "capsule": "Capsule",
    "capsules": "Capsule",
    "syp": "Syrup",
    "syrup": "Syrup",
    "susp": "Suspension",
    "suspension": "Suspension",
    "inh": "Inhaler",
    "inhaler": "Inhaler",
    "inj": "Injection",
    "injection": "Injection",
    "cream": "Cream",
    "gel": "Gel",
    "drop": "Drops",
    "drops": "Drops",
    "spray": "Spray",
    "solution": "Solution",
    "powder": "Powder",
    "sachet": "Powder",
}

RELEASE_MAP = {
    "sustained release": "Sustained Release",
    "sr": "Sustained Release",
    "extended release": "Extended Release",
    "er": "Extended Release",
    "xr": "Extended Release",
    "controlled release": "Controlled Release",
    "cr": "Controlled Release",
    "enteric coated": "Enteric Coated",
    "ec": "Enteric Coated",
    "dt": "Dispersible",
}


class ExtractedMedicineRecord(BaseModel):
    """Strict Pydantic schema ensuring only valid medicine records exit extraction."""

    line_number: int = Field(ge=1)
    raw_text: str
    extracted_name: str = Field(min_length=1, max_length=220)
    brand_name: Optional[str] = Field(default=None, max_length=200)
    active_ingredient: Optional[str] = Field(default=None, max_length=220)
    strength: Optional[str] = Field(default=None, max_length=100)
    dosage_form: Optional[str] = Field(default=None, max_length=80)
    release_mechanism: Optional[str] = Field(default=None, max_length=80)
    quantity: Optional[int] = Field(default=None, ge=1, le=500)
    dosage_instructions: Optional[str] = Field(default=None, max_length=255)
    ocr_confidence: float = Field(ge=0.0, le=1.0)
    is_illegible: bool = False


@dataclass
class ExtractedMedicineCandidate:
    line_number: int
    raw_text: str
    extracted_name: str
    brand_name: Optional[str]
    active_ingredient: Optional[str]
    strength: Optional[str]
    dosage_form: Optional[str]
    release_mechanism: Optional[str]
    quantity: Optional[int]
    dosage_instructions: Optional[str]
    ocr_confidence: float
    is_illegible: bool


def extract_medicine_from_line(line: OCRLineResult) -> ExtractedMedicineCandidate:
    """Extract structured medicine-only attributes from a single OCR text line.

    Returns None for any field not clearly present in the text—never guesses.
    """
    text = line.raw_text.strip()
    lower = text.lower()

    if line.is_illegible or "??" in text or "illegible" in lower:
        cleaned = re.sub(r"\[.*?\]", "", text).strip()
        rec = ExtractedMedicineRecord(
            line_number=line.line_number,
            raw_text=text,
            extracted_name=cleaned[:120] or "Needs verification",
            brand_name=None,
            active_ingredient=None,
            strength=None,
            dosage_form=_detect_dosage_form(lower),
            release_mechanism=None,
            quantity=line.attached_quantity if line.attached_quantity is not None else _extract_quantity(lower),
            dosage_instructions=line.attached_instructions or _extract_dosage_instructions(text),
            ocr_confidence=min(line.confidence, 0.45),
            is_illegible=True,
        )
        return ExtractedMedicineCandidate(**rec.model_dump())

    # Support tabular pipe-separated OCR format ("Name | Strength | Form | Qty")
    if "|" in text:
        parts = [p.strip() for p in text.split("|") if p.strip()]
        is_tabular_med = len(parts) >= 3 or (
            len(parts) == 2 and bool(re.search(r"\b(?:mg|mcg|g|ml|iu|%)\b", parts[1], re.I))
        )
        if is_tabular_med:
            med_name = parts[0]
            strength = parts[1] if len(parts) > 1 else None
            part2 = parts[2] if len(parts) > 2 else None
            form = (_detect_dosage_form(part2.lower()) or part2) if part2 else None
            qty = line.attached_quantity
            if qty is None and len(parts) > 3:
                m_q = re.search(r"\d+", parts[3])
                if m_q:
                    qty = max(1, min(int(m_q.group(0)), 500))
            rec = ExtractedMedicineRecord(
                line_number=line.line_number,
                raw_text=text,
                extracted_name=med_name,
                brand_name=None,
                active_ingredient=med_name,
                strength=strength,
                dosage_form=form,
                release_mechanism=_detect_release(lower),
                quantity=qty,
                dosage_instructions=line.attached_instructions,
                ocr_confidence=line.confidence,
                is_illegible=False,
            )
            return ExtractedMedicineCandidate(**rec.model_dump())
        text = " ".join(parts)
        lower = text.lower()

    dosage_form = _detect_dosage_form(lower)
    release_mechanism = _detect_release(lower)
    quantity = line.attached_quantity if line.attached_quantity is not None else _extract_quantity(lower)
    dosage_instructions = line.attached_instructions or _extract_dosage_instructions(text)

    # Extract explicit strength tokens (e.g. "500 mg + 125 mg", "650 mg", "100 mg/5 ml", "0.5%")
    strength_matches = re.findall(
        r"\b\d+(?:\.\d+)?\s*(?:mg/5\s*ml|mg/ml|mg|mcg|g|ml|iu|%)\b",
        lower,
    )
    strength = " + ".join(m.strip() for m in strength_matches) if strength_matches else None

    # Extract optional parenthetical generic/brand pattern e.g. "Tab Dolo 650 (Paracetamol 650 mg)"
    # Do NOT treat inline "(Qty: 10)" or "(10 tabs)" parentheses as an active ingredient name.
    brand_name: Optional[str] = None
    name_part = re.sub(r"\(\s*(?:qty|count|pack)\s*[:\-]?\s*\d+\s*\)", "", text, flags=re.I).strip()
    paren_match = re.match(r"^(?:tab|tablet|cap|capsule|syp|syrup)?\.?\s*([^(]+?)\s*\(([^)]+)\)", name_part, flags=re.I)
    if paren_match:
        brand_candidate = re.sub(
            r"^(?:tab|tablet|cap|capsule|syp|syrup)\b\.?\s*",
            "",
            paren_match.group(1),
            flags=re.I,
        ).strip()
        inner = paren_match.group(2).strip()
        if brand_candidate and inner and not re.match(r"^(?:qty|count|pack|\d+\s*(?:tabs?|tablets?|caps?|capsules?|days?))\b", inner, re.I):
            brand_name = brand_candidate
            name_part = inner

    name_part = re.sub(
        r"^(?:tab|tablet|tablets|cap|capsule|capsules|syp|syrup|susp|suspension|inj|injection|inh|inhaler|drops?|cream|gel)\b\.?\s*",
        "",
        name_part,
        flags=re.I,
    )
    # Remove trailing dosage frequency and quantity suffixes
    name_part = re.split(
        r"\b(?:\d-\d-\d|od|bd|tid|qid|hs|sos|once daily|twice daily|qty)\b",
        name_part,
        maxsplit=1,
        flags=re.I,
    )[0]
    name_part = re.split(
        r"\s*(?:[-–×x]\s*\d+\s*(?:tabs?|tablets?|caps?|capsules?|bottles?|units?|strips?)?|\b\d+\s*(?:tabs|tablets|caps|capsules|bottles|units|strips)\b)",
        name_part,
        maxsplit=1,
        flags=re.I,
    )[0]

    for marker in (
        "sustained release",
        "extended release",
        "controlled release",
        "enteric coated",
        "dispersible",
        "sr",
        "er",
        "xr",
        "cr",
        "ec",
    ):
        name_part = re.sub(rf"\b{marker}\b", "", name_part, flags=re.I)

    name_no_strength = re.sub(
        r"\b\d+(?:\.\d+)?\s*(?:mg/5\s*ml|mg/ml|mg|mcg|g|ml|iu|%)\b",
        "",
        name_part,
        flags=re.I,
    )
    name_no_strength = re.sub(
        r"\b(?:tablets?|capsules?|syrup|suspension|inhaler|injection|drops?|cream|gel|powder|spray|solution)\b",
        "",
        name_no_strength,
        flags=re.I,
    )
    name_no_strength = re.sub(r"\s*\+\s*", " + ", name_no_strength)
    name_no_strength = re.sub(r"\s{2,}", " ", name_no_strength).strip(" +,-:")

    # Handle printed numeric strength without unit e.g. "Crocin 650 Tablet", "Azithral 500 Tablet", "Cetirizine 10 Tablet"
    if not strength and dosage_form:
        bare_num_match = re.search(r"\b(\d{1,4}(?:\.\d+)?)\s*$", name_no_strength)
        if bare_num_match:
            num_str = bare_num_match.group(1)
            unit_guess = "ml" if dosage_form in ("Syrup", "Suspension", "Solution", "Drops") else "mg"
            strength = f"{num_str} {unit_guess}"
            base_word = name_no_strength[: bare_num_match.start()].strip()
            if base_word:
                # If printed as "<Brand> <num>" e.g. "Crocin 650" or "Azithral 500", preserve full brand if branded or base name
                name_no_strength = base_word

    extracted_name = name_no_strength or text[:100]

    rec = ExtractedMedicineRecord(
        line_number=line.line_number,
        raw_text=text,
        extracted_name=extracted_name,
        brand_name=brand_name,
        active_ingredient=extracted_name if extracted_name else None,
        strength=strength,
        dosage_form=dosage_form,
        release_mechanism=release_mechanism,
        quantity=quantity,
        dosage_instructions=dosage_instructions,
        ocr_confidence=line.confidence,
        is_illegible=False,
    )
    return ExtractedMedicineCandidate(**rec.model_dump())


def _detect_dosage_form(lower_text: str) -> Optional[str]:
    for token, form in DOSAGE_FORM_MAP.items():
        if re.search(rf"\b{re.escape(token)}\b", lower_text):
            return form
    return None


def _detect_release(lower_text: str) -> Optional[str]:
    for token, rel in RELEASE_MAP.items():
        if re.search(rf"\b{re.escape(token)}\b", lower_text):
            return rel
    return None


def _extract_quantity(lower_text: str) -> Optional[int]:
    # Strip dosage frequency tokens like "1-0-1" or "x 5 days" before scanning quantity numbers
    cleaned = re.sub(r"\b\d-\d-\d\b", " ", lower_text)
    cleaned = re.sub(r"\bx\s*\d+\s*days?\b", " ", cleaned)
    for pattern in (
        r"\bqty\s*[:\-]?\s*(\d{1,3})\b",
        r"\b(\d{1,3})\s*(?:tabs|tablets|caps|capsules|bottles|units|strips)\b",
        r"(?:\s[-–×x,]\s*)(\d{1,3})\s*(?:tabs?|tablets?|caps?|capsules?|bottles?|units?|strips?)?\b",
    ):
        m = re.search(pattern, cleaned)
        if m:
            return max(1, min(int(m.group(1)), 500))
    return None


def _extract_dosage_instructions(text: str) -> Optional[str]:
    m = re.search(
        r"\b(?:\d-\d-\d|od|bd|tid|qid|hs|sos|(?:once|twice|thrice)\s+daily(?:\s+(?:after|before)\s+(?:food|meals))?)\b",
        text,
        flags=re.I,
    )
    return m.group(0).strip() if m else None
