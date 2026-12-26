"""7. Safety and Uncertainty Detection Service."""

from dataclasses import dataclass
from typing import Optional

from app.core.config import get_settings
from app.models.enums import MedicineReviewStatus

UNCLEAR_MEDICINE_WARNING = (
    "Medicine name could not be identified confidently. "
    "Please check and correct it."
)


@dataclass
class SafetyAssessment:
    review_status: MedicineReviewStatus
    requires_professional_review: bool
    warning_message: Optional[str]


def assess_item_safety(
    *,
    ocr_confidence: float,
    matching_confidence: float,
    is_illegible: bool,
    mismatch_reasons: list[str],
    matched_medicine_id: Optional[str],
) -> SafetyAssessment:
    """Evaluate AI extraction and matching uncertainty.

    Enforces clinical safety: low-confidence or unmatched items are flagged for
    patient review and professional verification, and never auto-approved.
    """
    threshold = get_settings().OCR_CONFIDENCE_THRESHOLD

    if is_illegible or ocr_confidence < threshold:
        return SafetyAssessment(
            review_status=MedicineReviewStatus.LOW_CONFIDENCE,
            requires_professional_review=True,
            warning_message=UNCLEAR_MEDICINE_WARNING,
        )

    if not matched_medicine_id or matching_confidence < threshold or mismatch_reasons:
        detail = "; ".join(mismatch_reasons) if mismatch_reasons else "No exact formulation match in verified catalogue."
        return SafetyAssessment(
            review_status=MedicineReviewStatus.PROFESSIONAL_VERIFICATION_REQUIRED,
            requires_professional_review=True,
            warning_message=f"{UNCLEAR_MEDICINE_WARNING} ({detail})",
        )

    return SafetyAssessment(
        review_status=MedicineReviewStatus.NEEDS_REVIEW,
        requires_professional_review=False,
        warning_message=None,
    )
