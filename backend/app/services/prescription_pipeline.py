"""End-to-end AI prescription OCR, extraction, formulation matching, and safety pipeline."""

from datetime import datetime, timezone
import hashlib

from sqlalchemy.orm import Session

from app.ai.extraction_service import extract_medicine_from_line
from app.ai.matching_engine import match_medicine_formulation
from app.ai.ocr_service import OCRDocumentResult, OCRExtractionError, OCRLineResult, get_ocr_provider
from app.ai.safety_uncertainty import UNCLEAR_MEDICINE_WARNING, assess_item_safety
from app.core.storage import get_storage_provider
from app.models.enums import (
    AIJobStatus,
    MedicineReviewStatus,
    NotificationType,
    PrescriptionStatus,
)
from app.models.prescription import AIProcessingJob, Prescription, PrescriptionItem
from app.services.notifications import create_notification


def run_prescription_ai_pipeline(db: Session, prescription_id: str) -> AIProcessingJob:
    """Execute OCR -> Extraction -> Normalisation & Matching -> Safety Check.

    Never fabricates medicines when OCR fails or produces no readable lines.
    """
    rx = db.get(Prescription, prescription_id)
    if not rx:
        raise ValueError(f"Prescription {prescription_id} not found")

    rx.status = PrescriptionStatus.PROCESSING
    db.flush()

    storage = get_storage_provider()
    provider = get_ocr_provider()

    job = AIProcessingJob(
        prescription_id=rx.id,
        input_reference=rx.storage_object_key,
        provider_name=getattr(provider, "PROVIDER_NAME", "ocr_provider"),
        model_version=getattr(provider, "MODEL_VERSION", "v1"),
        status=AIJobStatus.RUNNING,
    )
    db.add(job)
    db.flush()

    try:
        file_bytes = storage.read_bytes(rx.storage_object_key)
        file_sha256 = hashlib.sha256(file_bytes).hexdigest()

        # Reuse prior OCR lines when the SAME authenticated patient retries the identical file
        ocr_doc = None
        prior_rx_ids = (
            db.query(Prescription.id)
            .filter(
                Prescription.patient_user_id == rx.patient_user_id,
                Prescription.id != rx.id,
                Prescription.deleted_at.is_(None),
            )
            .order_by(Prescription.created_at.desc())
            .limit(15)
            .all()
        )
        if prior_rx_ids:
            prior_jobs = (
                db.query(AIProcessingJob)
                .filter(
                    AIProcessingJob.prescription_id.in_([r[0] for r in prior_rx_ids]),
                    AIProcessingJob.status.in_([AIJobStatus.COMPLETED, AIJobStatus.REVIEW_REQUIRED]),
                )
                .order_by(AIProcessingJob.created_at.desc())
                .all()
            )
            for pj in prior_jobs:
                meta = pj.extracted_structured_data or {}
                if isinstance(meta, dict) and meta.get("file_sha256") == file_sha256 and isinstance(meta.get("raw_lines"), list):
                    reused_lines = [
                        OCRLineResult(
                            line_number=int(entry["line_number"]),
                            raw_text=str(entry["raw_text"]),
                            confidence=float(entry["confidence"]),
                            is_illegible=bool(entry.get("is_illegible", False)),
                            attached_quantity=entry.get("attached_quantity"),
                            attached_instructions=entry.get("attached_instructions"),
                        )
                        for entry in meta["raw_lines"]
                    ]
                    ocr_doc = OCRDocumentResult(
                        provider_name=pj.provider_name,
                        model_version=pj.model_version,
                        ocr_configured=True,
                        prescriber_name=None,
                        prescribed_date=None,
                        lines=reused_lines,
                        processing_ms=1,
                        notice=meta.get("notice"),
                    )
                    break

        if ocr_doc is None:
            ocr_doc = provider.extract_document(file_bytes, rx.original_filename, rx.content_type)

        rx.prescriber_name = None
        rx.prescribed_date = None

        for existing in list(rx.items):
            db.delete(existing)
        db.flush()

        extracted_summary = []
        confidences = {}
        any_review_needed = False

        if not ocr_doc.lines:
            any_review_needed = True
            # Surface an explicit unconfirmed entry for the patient to check/enter manually—never guess!
            item = PrescriptionItem(
                prescription_id=rx.id,
                line_number=1,
                raw_text=ocr_doc.notice or "No readable text detected",
                extracted_name="",
                active_ingredient=None,
                strength=None,
                dosage_form=None,
                release_mechanism=None,
                quantity=None,
                dosage_instructions=None,
                ocr_confidence=0.0,
                matching_confidence=0.0,
                review_status=MedicineReviewStatus.LOW_CONFIDENCE,
                safety_warning=ocr_doc.notice or UNCLEAR_MEDICINE_WARNING,
                matched_medicine_id=None,
                patient_corrected=False,
                original_extracted_snapshot={},
            )
            db.add(item)
        else:
            for line in ocr_doc.lines:
                cand = extract_medicine_from_line(line)
                match_res = match_medicine_formulation(
                    db,
                    ingredient_text=cand.active_ingredient or cand.brand_name,
                    strength_text=cand.strength,
                    dosage_form=cand.dosage_form,
                    release_mechanism=cand.release_mechanism,
                )
                safety = assess_item_safety(
                    ocr_confidence=cand.ocr_confidence,
                    matching_confidence=match_res.confidence,
                    is_illegible=cand.is_illegible,
                    mismatch_reasons=match_res.mismatch_reasons,
                    matched_medicine_id=match_res.medicine.id if match_res.medicine else None,
                )
                if safety.requires_professional_review:
                    any_review_needed = True

                resolved_brand = cand.brand_name or match_res.matched_brand_name
                resolved_ingredient = (
                    match_res.medicine.generic_name
                    if match_res.medicine and match_res.matched_brand_name
                    else cand.active_ingredient
                )
                snapshot = {
                    "extracted_name": cand.extracted_name,
                    "brand_name": resolved_brand,
                    "active_ingredient": resolved_ingredient,
                    "strength": cand.strength,
                    "dosage_form": cand.dosage_form,
                    "release_mechanism": cand.release_mechanism,
                    "quantity": cand.quantity,
                    "dosage_instructions": cand.dosage_instructions,
                }
                item = PrescriptionItem(
                    prescription_id=rx.id,
                    line_number=cand.line_number,
                    raw_text=cand.raw_text,
                    extracted_name=cand.extracted_name,
                    brand_name=resolved_brand,
                    active_ingredient=resolved_ingredient,
                    strength=cand.strength,
                    dosage_form=cand.dosage_form,
                    release_mechanism=cand.release_mechanism,
                    quantity=cand.quantity,
                    dosage_instructions=cand.dosage_instructions,
                    ocr_confidence=round(cand.ocr_confidence, 3),
                    matching_confidence=round(match_res.confidence, 3),
                    review_status=safety.review_status,
                    safety_warning=safety.warning_message,
                    matched_medicine_id=match_res.medicine.id if match_res.medicine else None,
                    patient_corrected=False,
                    original_extracted_snapshot=snapshot,
                )
                db.add(item)
                extracted_summary.append({
                    **snapshot,
                    "ocr_confidence": round(cand.ocr_confidence, 3),
                    "match_type": match_res.match_type,
                    "matched_medicine_id": match_res.medicine.id if match_res.medicine else None,
                    "requires_review": safety.requires_professional_review,
                })
                confidences[f"line_{cand.line_number}"] = {
                    "ocr": round(cand.ocr_confidence, 3),
                    "matching": round(match_res.confidence, 3),
                }

        rx.status = PrescriptionStatus.REVIEW_REQUIRED
        job.status = AIJobStatus.REVIEW_REQUIRED if any_review_needed else AIJobStatus.COMPLETED
        job.requires_professional_review = any_review_needed
        job.extracted_structured_data = {
            "ocr_configured": ocr_doc.ocr_configured,
            "notice": ocr_doc.notice,
            "file_sha256": file_sha256,
            "raw_lines": [
                {
                    "line_number": ln.line_number,
                    "raw_text": ln.raw_text,
                    "confidence": ln.confidence,
                    "is_illegible": ln.is_illegible,
                    "attached_quantity": ln.attached_quantity,
                    "attached_instructions": ln.attached_instructions,
                }
                for ln in ocr_doc.lines
            ],
            "items": extracted_summary,
        }
        job.confidence_scores = confidences
        job.processing_ms = ocr_doc.processing_ms
        job.completed_at = datetime.now(timezone.utc)

        create_notification(
            db,
            user_id=rx.patient_user_id,
            notification_type=(
                NotificationType.PRESCRIPTION_REVIEW_REQUIRED
                if any_review_needed
                else NotificationType.PRESCRIPTION_PROCESSED
            ),
            title=(
                "Prescription needs your review"
                if any_review_needed
                else "Prescription OCR complete"
            ),
            message=(
                "Please verify extracted medicine details before checking nearby pharmacy availability."
            ),
            metadata={"prescription_id": rx.id},
        )
        db.commit()
        db.refresh(job)
        return job

    except OCRExtractionError as exc:
        rx.status = PrescriptionStatus.FAILED
        job.status = AIJobStatus.FAILED
        job.error_message = str(exc)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(job)
        return job

    except Exception as exc:
        rx.status = PrescriptionStatus.FAILED
        job.status = AIJobStatus.FAILED
        job.error_message = str(exc)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(job)
        return job
