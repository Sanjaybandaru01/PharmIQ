"""Prescription upload, AI OCR extraction, strict patient isolation, and confirmation endpoints."""

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session, joinedload

from app.ai.availability_search import find_prescription_pharmacy_availability
from app.ai.matching_engine import match_medicine_formulation
from app.ai.safety_uncertainty import assess_item_safety
from app.core.deps import require_roles
from app.core.storage import get_storage_provider
from app.db.session import get_db
from app.models.enums import MedicineReviewStatus, PrescriptionStatus, UserRole
from app.models.prescription import Prescription, PrescriptionItem
from app.models.user import User
from app.schemas.patient import PrescriptionItemOut, PrescriptionItemsPatchRequest
from app.services.audit import record_audit_log
from app.services.prescription_pipeline import run_prescription_ai_pipeline

router = APIRouter(prefix="/prescriptions", tags=["Prescriptions"])


def _serialize_prescription(rx: Prescription, viewer_user_id: str) -> dict:
    storage = get_storage_provider()
    signed_url = storage.get_signed_access_url(rx.storage_object_key, viewer_user_id)
    latest_job = sorted(rx.ai_jobs, key=lambda j: j.created_at, reverse=True)[0] if rx.ai_jobs else None
    extracted_meta = latest_job.extracted_structured_data if latest_job else {}
    return {
        "id": rx.id,
        "original_filename": rx.original_filename,
        "content_type": rx.content_type,
        "signed_file_url": signed_url,
        "status": rx.status.value,
        "prescriber_name": None,
        "prescribed_date": None,
        "patient_confirmed_at": rx.patient_confirmed_at.isoformat() if rx.patient_confirmed_at else None,
        "notes": rx.notes,
        "created_at": rx.created_at.isoformat(),
        "ai_job": {
            "id": latest_job.id,
            "provider_name": latest_job.provider_name,
            "model_version": latest_job.model_version,
            "status": latest_job.status.value,
            "requires_professional_review": latest_job.requires_professional_review,
            "processing_ms": latest_job.processing_ms,
            "error_message": latest_job.error_message,
            "notice": extracted_meta.get("notice") if isinstance(extracted_meta, dict) else None,
        }
        if latest_job
        else None,
        "items": [
            PrescriptionItemOut.model_validate(it).model_dump()
            for it in sorted(rx.items, key=lambda i: i.line_number)
        ],
    }


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_prescription(
    file: UploadFile = File(...),
    notes: str | None = Form(default=None),
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    """Upload a prescription image, PDF, or text file into private storage and run AI OCR + matching."""
    file_bytes = await file.read()
    storage = get_storage_provider()
    try:
        object_key = storage.save_bytes(
            category="prescriptions",
            owner_id=current_user.id,
            filename=file.filename or "prescription.png",
            data=file_bytes,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_FILE", "message": str(exc)},
        )

    rx = Prescription(
        patient_user_id=current_user.id,
        original_filename=file.filename or "prescription.png",
        content_type=file.content_type or "application/octet-stream",
        storage_object_key=object_key,
        status=PrescriptionStatus.UPLOADED,
        notes=notes,
    )
    db.add(rx)
    db.commit()
    db.refresh(rx)

    run_prescription_ai_pipeline(db, rx.id)

    rx_loaded = (
        db.query(Prescription)
        .options(joinedload(Prescription.items), joinedload(Prescription.ai_jobs))
        .filter(Prescription.id == rx.id)
        .first()
    )
    record_audit_log(
        db,
        action="PRESCRIPTION_UPLOADED",
        resource_type="Prescription",
        resource_id=rx.id,
        actor=current_user,
    )
    db.commit()
    return _serialize_prescription(rx_loaded, current_user.id)


@router.get("")
def list_my_prescriptions(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    """List only the authenticated patient's prescriptions."""
    query = (
        db.query(Prescription)
        .options(joinedload(Prescription.items), joinedload(Prescription.ai_jobs))
        .filter(Prescription.patient_user_id == current_user.id, Prescription.deleted_at.is_(None))
        .order_by(Prescription.created_at.desc())
    )
    total = query.count()
    rows = query.offset((page - 1) * page_size).limit(page_size).all()
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [_serialize_prescription(r, current_user.id) for r in rows],
    }


@router.get("/{prescription_id}")
def get_prescription_detail(
    prescription_id: str,
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    """Fetch prescription detail with strict patient-level isolation."""
    rx = (
        db.query(Prescription)
        .options(joinedload(Prescription.items), joinedload(Prescription.ai_jobs))
        .filter(Prescription.id == prescription_id, Prescription.deleted_at.is_(None))
        .first()
    )
    if not rx:
        raise HTTPException(status_code=404, detail={"code": "PRESCRIPTION_NOT_FOUND", "message": "Prescription not found."})
    if rx.patient_user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "PRESCRIPTION_ACCESS_DENIED", "message": "You do not have access to another patient's prescription."},
        )
    return _serialize_prescription(rx, current_user.id)


@router.patch("/{prescription_id}/items")
def update_prescription_items(
    prescription_id: str,
    payload: PrescriptionItemsPatchRequest,
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    """Allow patients to confirm or edit extracted OCR details before viewing nearby availability.

    Patient confirmation only confirms OCR extraction accuracy—it does not
    medically validate the prescription or authorise dispensing.
    """
    rx = (
        db.query(Prescription)
        .options(joinedload(Prescription.items), joinedload(Prescription.ai_jobs))
        .filter(Prescription.id == prescription_id, Prescription.deleted_at.is_(None))
        .first()
    )
    if not rx:
        raise HTTPException(status_code=404, detail={"code": "PRESCRIPTION_NOT_FOUND", "message": "Prescription not found."})
    if rx.patient_user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "PRESCRIPTION_ACCESS_DENIED", "message": "Cannot modify another patient's prescription."},
        )

    item_map = {it.id: it for it in rx.items}
    corrections_log = []

    if payload.deleted_item_ids:
        delete_set = set(payload.deleted_item_ids)
        for existing in list(rx.items):
            if existing.id in delete_set:
                db.delete(existing)
                item_map.pop(existing.id, None)

    for upd in payload.items:
        item = item_map.get(upd.id)
        if not item:
            continue

        changed = (
            item.extracted_name != upd.extracted_name
            or item.brand_name != upd.brand_name
            or item.active_ingredient != upd.active_ingredient
            or item.strength != upd.strength
            or item.dosage_form != upd.dosage_form
            or item.release_mechanism != upd.release_mechanism
            or item.quantity != upd.quantity
            or item.dosage_instructions != upd.dosage_instructions
        )
        if changed:
            corrections_log.append({
                "item_id": item.id,
                "before": item.original_extracted_snapshot,
                "after": upd.model_dump(),
            })
            item.patient_corrected = True

        item.extracted_name = upd.extracted_name.strip()
        item.brand_name = upd.brand_name.strip() if upd.brand_name else None
        item.active_ingredient = (upd.active_ingredient or upd.extracted_name).strip()
        item.strength = upd.strength.strip() if upd.strength else None
        item.dosage_form = upd.dosage_form.strip() if upd.dosage_form else None
        item.release_mechanism = upd.release_mechanism.strip() if upd.release_mechanism else None
        item.quantity = upd.quantity
        item.dosage_instructions = upd.dosage_instructions.strip() if upd.dosage_instructions else None

        if upd.matched_medicine_id:
            item.matched_medicine_id = upd.matched_medicine_id
            item.matching_confidence = 1.0
            item.review_status = MedicineReviewStatus.PATIENT_VERIFIED
            item.safety_warning = None
        else:
            match_res = match_medicine_formulation(
                db,
                ingredient_text=item.active_ingredient or item.brand_name,
                strength_text=item.strength,
                dosage_form=item.dosage_form,
                release_mechanism=item.release_mechanism,
            )
            item.matched_medicine_id = match_res.medicine.id if match_res.medicine else None
            item.matching_confidence = round(match_res.confidence, 3)
            if upd.confirm_verified and item.matched_medicine_id:
                item.review_status = MedicineReviewStatus.PATIENT_VERIFIED
                item.safety_warning = None
            elif upd.confirm_verified and payload.confirm_prescription_review:
                item.review_status = MedicineReviewStatus.PATIENT_VERIFIED
                item.safety_warning = None
            else:
                safety = assess_item_safety(
                    ocr_confidence=1.0 if item.patient_corrected else item.ocr_confidence,
                    matching_confidence=item.matching_confidence,
                    is_illegible=False,
                    mismatch_reasons=match_res.mismatch_reasons,
                    matched_medicine_id=item.matched_medicine_id,
                )
                item.review_status = safety.review_status
                item.safety_warning = safety.warning_message

    next_line = max((it.line_number for it in rx.items), default=0) + 1
    for added in payload.new_items:
        match_res = match_medicine_formulation(
            db,
            ingredient_text=added.active_ingredient or added.extracted_name or added.brand_name,
            strength_text=added.strength,
            dosage_form=added.dosage_form,
            release_mechanism=added.release_mechanism,
        )
        new_item = PrescriptionItem(
            prescription_id=rx.id,
            line_number=next_line,
            raw_text=added.extracted_name,
            extracted_name=added.extracted_name.strip(),
            brand_name=added.brand_name.strip() if added.brand_name else None,
            active_ingredient=(added.active_ingredient or added.extracted_name).strip(),
            strength=added.strength,
            dosage_form=added.dosage_form,
            release_mechanism=added.release_mechanism,
            quantity=added.quantity,
            dosage_instructions=added.dosage_instructions,
            ocr_confidence=1.0,
            matching_confidence=round(match_res.confidence, 3),
            matched_medicine_id=match_res.medicine.id if match_res.medicine else None,
            review_status=MedicineReviewStatus.PATIENT_VERIFIED,
            safety_warning=None,
            patient_corrected=True,
            original_extracted_snapshot={},
        )
        db.add(new_item)
        next_line += 1

    if corrections_log and rx.ai_jobs:
        latest_job = sorted(rx.ai_jobs, key=lambda j: j.created_at, reverse=True)[0]
        latest_job.user_corrections = list(latest_job.user_corrections or []) + corrections_log

    if payload.confirm_prescription_review:
        rx.status = PrescriptionStatus.CONFIRMED_BY_PATIENT
        rx.patient_confirmed_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(rx)
    return _serialize_prescription(rx, current_user.id)


@router.get("/{prescription_id}/availability")
def get_confirmed_prescription_availability(
    prescription_id: str,
    lat: Optional[float] = Query(default=None, ge=-90.0, le=90.0),
    lng: Optional[float] = Query(default=None, ge=-180.0, le=180.0),
    radius_km: float = Query(default=25.0, ge=1.0, le=500.0),
    filter: str = Query(default="nearest", pattern="^(nearest|all_available|partial|all)$"),
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    """Search nearby pharmacy availability ONLY after patient confirms extracted medicines."""
    rx = (
        db.query(Prescription)
        .options(joinedload(Prescription.items))
        .filter(Prescription.id == prescription_id, Prescription.deleted_at.is_(None))
        .first()
    )
    if not rx:
        raise HTTPException(status_code=404, detail={"code": "PRESCRIPTION_NOT_FOUND", "message": "Prescription not found."})
    if rx.patient_user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "PRESCRIPTION_ACCESS_DENIED", "message": "You do not have access to another patient's prescription."},
        )
    if rx.status != PrescriptionStatus.CONFIRMED_BY_PATIENT:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "PRESCRIPTION_NOT_CONFIRMED",
                "message": "Please verify and confirm your medicines before searching nearby pharmacies.",
            },
        )

    pharmacies = find_prescription_pharmacy_availability(
        db,
        rx_items=list(rx.items),
        latitude=lat,
        longitude=lng,
        radius_km=radius_km,
        filter_mode=filter,
    )
    return {
        "prescription_id": rx.id,
        "radius_km": radius_km,
        "filter": filter,
        "total_pharmacies": len(pharmacies),
        "pharmacies": pharmacies,
    }
