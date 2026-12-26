"""Admin control centre endpoints: overview, verification, users, owners, catalogue, AI & system monitoring."""

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import case, func, or_
from sqlalchemy.orm import Session, joinedload

from app.ai.normalisation_service import build_formulation_signature, normalize_ingredient_name
from app.core.cache import invalidate_catalogue_cache
from app.core.deps import get_client_ip, require_roles
from app.core.storage import get_storage_provider
from app.db.session import get_db
from app.models.enums import (
    AIJobStatus,
    AccountStatus,
    CatalogueVerificationStatus,
    NotificationType,
    PharmacyVerificationStatus,
    UserRole,
)
from app.models.medicine import (
    Manufacturer,
    MedicineBrand,
    MedicineCatalogue,
    MedicineIngredient,
)
from app.models.operations import AuditLog, SupportTicket
from app.models.pharmacy import PharmacyMembership, PharmacyProfile
from app.models.prescription import AIProcessingJob, Prescription
from app.models.user import User
from app.schemas.admin import (
    MedicineCatalogueCreate,
    MedicineCatalogueUpdate,
    PharmacyVerificationAction,
    UserAccountStatusUpdate,
)
from app.services.audit import record_audit_log
from app.services.notifications import create_notification

router = APIRouter(prefix="/admin", tags=["Admin"])


@router.get("/dashboard")
def get_admin_dashboard(
    _admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    user_role_rows = (
        db.query(User.role, func.count(User.id))
        .filter(User.deleted_at.is_(None))
        .group_by(User.role)
        .all()
    )
    role_counts = {r[0]: int(r[1]) for r in user_role_rows}
    total_patients = role_counts.get(UserRole.PATIENT, 0)
    total_owners = role_counts.get(UserRole.PHARMACY_OWNER, 0)

    ph_status_rows = (
        db.query(PharmacyProfile.verification_status, func.count(PharmacyProfile.id))
        .filter(PharmacyProfile.deleted_at.is_(None))
        .group_by(PharmacyProfile.verification_status)
        .all()
    )
    ph_counts = {r[0]: int(r[1]) for r in ph_status_rows}
    pending_pharmacies = ph_counts.get(PharmacyVerificationStatus.PENDING, 0)
    approved_pharmacies = ph_counts.get(PharmacyVerificationStatus.APPROVED, 0)
    rejected_pharmacies = ph_counts.get(PharmacyVerificationStatus.REJECTED, 0)
    total_pharmacies = sum(ph_counts.values())

    total_medicines = db.query(func.count(MedicineCatalogue.id)).filter(MedicineCatalogue.deleted_at.is_(None)).scalar() or 0
    total_prescriptions = db.query(func.count(Prescription.id)).filter(Prescription.deleted_at.is_(None)).scalar() or 0

    ai_agg = (
        db.query(
            func.count(AIProcessingJob.id),
            func.coalesce(func.sum(case((AIProcessingJob.requires_professional_review.is_(True), 1), else_=0)), 0),
            func.coalesce(func.sum(case((AIProcessingJob.status == AIJobStatus.FAILED, 1), else_=0)), 0),
        )
        .one()
    )
    total_ai_jobs = int(ai_agg[0] or 0)
    review_ai_jobs = int(ai_agg[1] or 0)
    failed_ai_jobs = int(ai_agg[2] or 0)

    return {
        "kpis": {
            "total_patients": total_patients,
            "total_pharmacy_owners": total_owners,
            "registered_pharmacies": total_pharmacies,
            "pending_pharmacy_verifications": pending_pharmacies,
            "approved_pharmacies": approved_pharmacies,
            "rejected_pharmacies": rejected_pharmacies,
            "total_medicines_in_catalogue": total_medicines,
            "total_prescriptions": total_prescriptions,
            "total_ai_jobs": total_ai_jobs,
            "ai_jobs_requiring_review": review_ai_jobs,
            "failed_ai_jobs": failed_ai_jobs,
        },
        "system_health": {
            "api_status": "healthy",
            "database_status": "connected",
            "ai_ocr_service": "operational",
        },
    }


def _serialize_pharmacy_for_admin(
    ph: PharmacyProfile,
    admin_user_id: str,
    reviewer_names: Optional[dict[str, str]] = None,
) -> dict:
    storage = get_storage_provider()
    lic = ph.licences[0] if ph.licences else None
    doc_url = (
        storage.get_signed_access_url(lic.document_object_key, admin_user_id)
        if lic and lic.document_object_key
        else None
    )
    reviewer_name = None
    if ph.verified_by_admin_id and reviewer_names:
        reviewer_name = reviewer_names.get(ph.verified_by_admin_id)
    return {
        "id": ph.id,
        "name": ph.name,
        "owner_name": ph.owner_name,
        "contact_number": ph.contact_number,
        "email": ph.email,
        "business_registration_number": ph.business_registration_number,
        "gstin": ph.gstin,
        "description": ph.description,
        "operating_hours": ph.operating_hours,
        "verification_status": ph.verification_status.value.upper(),
        "rejection_reason": ph.rejection_reason,
        "hours_verified": ph.hours_verified,
        "verified_by_admin_id": ph.verified_by_admin_id,
        "verified_by_admin_name": reviewer_name,
        "verified_at": ph.verified_at.isoformat() if ph.verified_at else None,
        "created_at": ph.created_at.isoformat(),
        "location": {
            "address": f"{ph.location.address_line_1}, {ph.location.city}, {ph.location.state} {ph.location.postal_code}",
            "city": ph.location.city,
            "state": ph.location.state,
            "postal_code": ph.location.postal_code,
            "latitude": ph.location.latitude,
            "longitude": ph.location.longitude,
        }
        if ph.location
        else None,
        "licence": {
            "licence_number": lic.licence_number,
            "licence_type": lic.licence_type,
            "issuing_authority": lic.issuing_authority,
            "verification_status": lic.verification_status.value.upper(),
            "signed_document_url": doc_url,
        }
        if lic
        else None,
    }


def _build_reviewer_name_map(db: Session, pharmacies: list[PharmacyProfile]) -> dict[str, str]:
    ids = {p.verified_by_admin_id for p in pharmacies if p.verified_by_admin_id}
    if not ids:
        return {}
    rows = db.query(User.id, User.full_name).filter(User.id.in_(ids)).all()
    return {r[0]: r[1] for r in rows}


def _filter_pharmacies_in_memory(
    rows: list[PharmacyProfile],
    *,
    area: Optional[str],
    q: Optional[str],
) -> list[PharmacyProfile]:
    out = rows
    if area and area.strip():
        q_area = area.strip().lower()
        out = [
            p
            for p in out
            if p.location
            and q_area in f"{p.location.address_line_1} {p.location.city} {p.location.state} {p.location.postal_code}".lower()
        ]
    if q and q.strip():
        needle = q.strip().lower()
        filtered = []
        for p in out:
            lic_no = p.licences[0].licence_number if p.licences else ""
            addr = f"{p.location.address_line_1} {p.location.city} {p.location.state} {p.location.postal_code}" if p.location else ""
            haystack = f"{p.name} {p.owner_name} {p.email} {p.contact_number} {lic_no} {addr}".lower()
            if needle in haystack:
                filtered.append(p)
        out = filtered
    return out


@router.get("/pharmacies/pending")
def list_pending_pharmacies(
    area: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(PharmacyProfile)
        .options(joinedload(PharmacyProfile.location), joinedload(PharmacyProfile.licences))
        .filter(
            PharmacyProfile.verification_status == PharmacyVerificationStatus.PENDING,
            PharmacyProfile.deleted_at.is_(None),
        )
        .order_by(PharmacyProfile.created_at.asc())
        .all()
    )
    filtered = _filter_pharmacies_in_memory(rows, area=area, q=q)
    total = len(filtered)
    sliced = filtered[(page - 1) * page_size : page * page_size]
    reviewer_names = _build_reviewer_name_map(db, sliced)
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [_serialize_pharmacy_for_admin(p, admin.id, reviewer_names) for p in sliced],
    }


@router.get("/pharmacies")
def list_all_pharmacies(
    status_filter: Optional[PharmacyVerificationStatus] = Query(default=None, alias="status"),
    area: Optional[str] = Query(default=None, description="Optional city/area/pincode filter for Admin"),
    q: Optional[str] = Query(default=None, description="Search by pharmacy name, owner, licence, or contact"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    query = (
        db.query(PharmacyProfile)
        .options(joinedload(PharmacyProfile.location), joinedload(PharmacyProfile.licences))
        .filter(PharmacyProfile.deleted_at.is_(None))
        .order_by(PharmacyProfile.created_at.desc())
    )
    if status_filter:
        query = query.filter(PharmacyProfile.verification_status == status_filter)
    rows = _filter_pharmacies_in_memory(query.all(), area=area, q=q)
    total = len(rows)
    sliced = rows[(page - 1) * page_size : page * page_size]
    reviewer_names = _build_reviewer_name_map(db, sliced)
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [_serialize_pharmacy_for_admin(p, admin.id, reviewer_names) for p in sliced],
    }


@router.patch("/pharmacies/{pharmacy_id}/verification")
def verify_or_reject_pharmacy(
    pharmacy_id: str,
    payload: PharmacyVerificationAction,
    request: Request,
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Admin manual verification of pharmacy registration and licence with strict state validation."""
    ph = (
        db.query(PharmacyProfile)
        .options(joinedload(PharmacyProfile.location), joinedload(PharmacyProfile.licences), joinedload(PharmacyProfile.memberships))
        .filter(PharmacyProfile.id == pharmacy_id, PharmacyProfile.deleted_at.is_(None))
        .first()
    )
    if not ph:
        raise HTTPException(status_code=404, detail={"code": "PHARMACY_NOT_FOUND", "message": "Pharmacy not found."})

    # Prevent double approval, double rejection, or approving/rejecting non-pending applications
    if payload.status in (PharmacyVerificationStatus.APPROVED, PharmacyVerificationStatus.REJECTED):
        if ph.verification_status == payload.status:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "ALREADY_IN_STATUS",
                    "message": f"Pharmacy application is already {ph.verification_status.value}.",
                },
            )
        allowed_from = {PharmacyVerificationStatus.PENDING}
        if payload.status == PharmacyVerificationStatus.APPROVED:
            allowed_from.add(PharmacyVerificationStatus.SUSPENDED)
        if ph.verification_status not in allowed_from:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "INVALID_STATUS_TRANSITION",
                    "message": f"Cannot mark a {ph.verification_status.value} application as {payload.status.value}. Owner must resubmit first.",
                },
            )
    elif payload.status == PharmacyVerificationStatus.SUSPENDED and ph.verification_status == PharmacyVerificationStatus.SUSPENDED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "ALREADY_SUSPENDED", "message": "Pharmacy is already SUSPENDED."},
        )

    if payload.status == PharmacyVerificationStatus.REJECTED and (not payload.reason or not payload.reason.strip()):
        raise HTTPException(status_code=400, detail={"code": "REASON_REQUIRED", "message": "Rejection reason is required."})

    now = datetime.now(timezone.utc)
    ph.verification_status = payload.status
    ph.rejection_reason = (
        payload.reason.strip()
        if payload.status in (PharmacyVerificationStatus.REJECTED, PharmacyVerificationStatus.SUSPENDED) and payload.reason
        else None
    )
    ph.verified_by_admin_id = admin.id
    ph.verified_at = now
    ph.hours_verified = payload.hours_verified if payload.status == PharmacyVerificationStatus.APPROVED else False

    for lic in ph.licences:
        lic.verification_status = payload.status
        lic.review_notes = payload.reason
        lic.reviewed_by_admin_id = admin.id
        lic.reviewed_at = now

    for mem in ph.memberships:
        create_notification(
            db,
            user_id=mem.user_id,
            notification_type=NotificationType.PHARMACY_VERIFICATION,
            title=f"Pharmacy verification update: {payload.status.value}",
            message=(
                f"{ph.name} has been {payload.status.value.lower()}."
                + (f" Reason: {ph.rejection_reason}" if ph.rejection_reason else "")
            ),
            metadata={"pharmacy_id": ph.id, "status": payload.status.value},
        )

    record_audit_log(
        db,
        action=f"PHARMACY_{payload.status.value}",
        resource_type="PharmacyProfile",
        resource_id=ph.id,
        actor=admin,
        ip_address=get_client_ip(request),
        details={"pharmacy_name": ph.name, "reason": ph.rejection_reason},
    )
    db.commit()
    db.refresh(ph)
    return _serialize_pharmacy_for_admin(ph, admin.id, {admin.id: admin.full_name})


@router.get("/users")
def list_users(
    role: Optional[UserRole] = Query(default=None),
    account_status: Optional[AccountStatus] = Query(default=None, alias="status"),
    q: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    _admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    query = db.query(User).filter(User.deleted_at.is_(None)).order_by(User.created_at.desc())
    if role:
        query = query.filter(User.role == role)
    if account_status:
        query = query.filter(User.status == account_status)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                User.full_name.ilike(needle),
                User.email.ilike(needle),
                User.mobile_number.ilike(needle),
            )
        )
    total = query.count()
    rows = query.offset((page - 1) * page_size).limit(page_size).all()
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [
            {
                "id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "mobile_number": u.mobile_number,
                "role": u.role.value,
                "status": u.status.value,
                "is_email_verified": u.is_email_verified,
                "is_mobile_verified": u.is_mobile_verified,
                "created_at": u.created_at.isoformat(),
            }
            for u in rows
        ],
    }


@router.get("/owners")
def list_pharmacy_owners(
    verification_status: Optional[str] = Query(default=None),
    account_status: Optional[AccountStatus] = Query(default=None),
    q: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    _admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Fetch all Pharmacy Owner accounts paired ONLY with their own associated pharmacy."""
    query = (
        db.query(User)
        .options(
            joinedload(User.pharmacy_memberships)
            .joinedload(PharmacyMembership.pharmacy)
            .joinedload(PharmacyProfile.location),
            joinedload(User.pharmacy_memberships)
            .joinedload(PharmacyMembership.pharmacy)
            .joinedload(PharmacyProfile.licences),
        )
        .filter(User.role == UserRole.PHARMACY_OWNER, User.deleted_at.is_(None))
        .order_by(User.created_at.desc())
    )
    if account_status:
        query = query.filter(User.status == account_status)

    owners = query.all()
    serialized = []
    q_low = q.strip().lower() if q and q.strip() else ""
    v_filter = verification_status.strip().upper() if verification_status and verification_status.strip() else ""

    for owner in owners:
        # Strictly pick this owner's primary/single membership
        mem = next((m for m in owner.pharmacy_memberships if m.is_primary), None) or (
            owner.pharmacy_memberships[0] if owner.pharmacy_memberships else None
        )
        ph = mem.pharmacy if (mem and mem.pharmacy and mem.pharmacy.deleted_at is None) else None
        ph_status = ph.verification_status.value.upper() if ph else "UNREGISTERED"

        if v_filter and ph_status != v_filter:
            continue

        if q_low:
            ph_name = ph.name if ph else ""
            ph_city = ph.location.city if (ph and ph.location) else ""
            haystack = f"{owner.full_name} {owner.email} {owner.mobile_number} {ph_name} {ph_city}".lower()
            if q_low not in haystack:
                continue

        lic = ph.licences[0] if (ph and ph.licences) else None
        serialized.append(
            {
                "id": owner.id,
                "full_name": owner.full_name,
                "email": owner.email,
                "mobile_number": owner.mobile_number,
                "status": owner.status.value,
                "is_email_verified": owner.is_email_verified,
                "is_mobile_verified": owner.is_mobile_verified,
                "created_at": owner.created_at.isoformat(),
                "pharmacy": {
                    "id": ph.id,
                    "name": ph.name,
                    "verification_status": ph_status,
                    "contact_number": ph.contact_number,
                    "city": ph.location.city if ph.location else None,
                    "state": ph.location.state if ph.location else None,
                    "address": (
                        f"{ph.location.address_line_1}, {ph.location.city}, {ph.location.state} {ph.location.postal_code}"
                        if ph.location
                        else None
                    ),
                    "licence_number": lic.licence_number if lic else None,
                    "verified_at": ph.verified_at.isoformat() if ph.verified_at else None,
                }
                if ph
                else None,
            }
        )

    total = len(serialized)
    paged = serialized[(page - 1) * page_size : page * page_size]
    return {"total": total, "page": page, "page_size": page_size, "items": paged}


@router.patch("/users/{user_id}/status")
def update_user_status(
    user_id: str,
    payload: UserAccountStatusUpdate,
    request: Request,
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    target = db.get(User, user_id)
    if not target or target.deleted_at is not None:
        raise HTTPException(status_code=404, detail={"code": "USER_NOT_FOUND", "message": "User not found."})
    if target.id == admin.id:
        raise HTTPException(status_code=400, detail={"code": "CANNOT_MODIFY_SELF", "message": "Cannot suspend your own admin account."})

    target.status = payload.status
    if payload.is_email_verified is not None:
        target.is_email_verified = payload.is_email_verified
    if payload.is_mobile_verified is not None:
        target.is_mobile_verified = payload.is_mobile_verified

    record_audit_log(
        db,
        action="ADMIN_USER_STATUS_UPDATED",
        resource_type="User",
        resource_id=target.id,
        actor=admin,
        ip_address=get_client_ip(request),
        details={"email": target.email, "role": target.role.value, "new_status": payload.status.value, "reason": payload.reason},
    )
    db.commit()
    return {"id": target.id, "status": target.status.value}


@router.get("/medicines")
def admin_list_medicines(
    q: Optional[str] = Query(default=None),
    verification_status: Optional[CatalogueVerificationStatus] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    _admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    meds = (
        db.query(MedicineCatalogue)
        .options(
            joinedload(MedicineCatalogue.ingredients),
            joinedload(MedicineCatalogue.brands).joinedload(MedicineBrand.manufacturer),
        )
        .filter(MedicineCatalogue.deleted_at.is_(None))
        .order_by(MedicineCatalogue.display_name.asc())
        .all()
    )
    if verification_status:
        meds = [m for m in meds if m.verification_status == verification_status]
    if q and q.strip():
        needle = q.strip().lower()
        meds = [
            m
            for m in meds
            if needle
            in f"{m.display_name} {m.generic_name} {m.strength_summary} {m.dosage_form} {' '.join(b.brand_name for b in m.brands)}".lower()
        ]
    total = len(meds)
    paged = meds[(page - 1) * page_size : page * page_size]
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [
            {
                "id": m.id,
                "generic_name": m.generic_name,
                "display_name": m.display_name,
                "dosage_form": m.dosage_form,
                "route": m.route,
                "release_mechanism": m.release_mechanism,
                "strength_summary": m.strength_summary,
                "is_combination": m.is_combination,
                "schedule_category": m.schedule_category,
                "requires_prescription": m.requires_prescription,
                "therapeutic_category": m.therapeutic_category,
                "verification_status": m.verification_status.value,
                "formulation_signature": m.formulation_signature,
                "brands": [
                    {
                        "id": b.id,
                        "brand_name": b.brand_name,
                        "manufacturer": b.manufacturer.name if b.manufacturer else None,
                        "mrp_reference_price": float(b.mrp_reference_price),
                    }
                    for b in m.brands
                ],
            }
            for m in paged
        ],
    }


@router.post("/medicines", status_code=status.HTTP_201_CREATED)
def admin_create_medicine(
    payload: MedicineCatalogueCreate,
    request: Request,
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Add a verified medicine formulation to the catalogue, preventing duplicate signatures."""
    signature = build_formulation_signature(
        [(i.ingredient_name, i.strength_value, i.strength_unit) for i in payload.ingredients],
        dosage_form=payload.dosage_form,
        route=payload.route,
        release_mechanism=payload.release_mechanism,
    )
    dup = (
        db.query(MedicineCatalogue)
        .filter(MedicineCatalogue.formulation_signature == signature, MedicineCatalogue.deleted_at.is_(None))
        .first()
    )
    if dup:
        raise HTTPException(
            status_code=409,
            detail={"code": "DUPLICATE_FORMULATION", "message": f"Equivalent formulation already exists: {dup.display_name}"},
        )

    med = MedicineCatalogue(
        generic_name=payload.generic_name.strip(),
        display_name=payload.display_name.strip(),
        dosage_form=payload.dosage_form.strip(),
        route=payload.route.strip(),
        release_mechanism=payload.release_mechanism.strip(),
        strength_summary=payload.strength_summary.strip(),
        is_combination=len(payload.ingredients) > 1,
        schedule_category=payload.schedule_category,
        requires_prescription=payload.requires_prescription,
        therapeutic_category=payload.therapeutic_category,
        formulation_signature=signature,
        verification_status=payload.verification_status,
    )
    db.add(med)
    db.flush()

    for ing in payload.ingredients:
        db.add(
            MedicineIngredient(
                medicine_id=med.id,
                ingredient_name=ing.ingredient_name.strip(),
                normalized_name=normalize_ingredient_name(ing.ingredient_name),
                strength_value=ing.strength_value,
                strength_unit=ing.strength_unit.lower(),
                salt_form=ing.salt_form,
            )
        )

    if payload.initial_brand_name:
        mfr_name = (payload.manufacturer_name or "Verified Pharma Labs").strip()
        mfr = db.query(Manufacturer).filter(Manufacturer.name == mfr_name).first()
        if not mfr:
            mfr = Manufacturer(name=mfr_name)
            db.add(mfr)
            db.flush()
        db.add(
            MedicineBrand(
                medicine_id=med.id,
                manufacturer_id=mfr.id,
                brand_name=payload.initial_brand_name.strip(),
                pack_size=payload.pack_size,
                mrp_reference_price=payload.mrp_reference_price,
            )
        )

    record_audit_log(
        db,
        action="MEDICINE_CATALOGUE_ADDED",
        resource_type="MedicineCatalogue",
        resource_id=med.id,
        actor=admin,
        ip_address=get_client_ip(request),
        details={"display_name": med.display_name, "signature": signature},
    )
    db.commit()
    invalidate_catalogue_cache()
    return {"id": med.id, "display_name": med.display_name, "formulation_signature": signature}


@router.patch("/medicines/{medicine_id}")
def admin_update_medicine(
    medicine_id: str,
    payload: MedicineCatalogueUpdate,
    request: Request,
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Edit catalogue medicine details while enforcing canonical signature uniqueness."""
    med = (
        db.query(MedicineCatalogue)
        .options(joinedload(MedicineCatalogue.ingredients))
        .filter(MedicineCatalogue.id == medicine_id, MedicineCatalogue.deleted_at.is_(None))
        .first()
    )
    if not med:
        raise HTTPException(status_code=404, detail={"code": "MEDICINE_NOT_FOUND", "message": "Catalogue medicine not found."})

    if payload.generic_name is not None:
        med.generic_name = payload.generic_name.strip()
    if payload.display_name is not None:
        med.display_name = payload.display_name.strip()
    if payload.dosage_form is not None:
        med.dosage_form = payload.dosage_form.strip()
    if payload.route is not None:
        med.route = payload.route.strip()
    if payload.release_mechanism is not None:
        med.release_mechanism = payload.release_mechanism.strip()
    if payload.strength_summary is not None:
        med.strength_summary = payload.strength_summary.strip()
    if payload.schedule_category is not None:
        med.schedule_category = payload.schedule_category.strip()
    if payload.requires_prescription is not None:
        med.requires_prescription = payload.requires_prescription
    if payload.therapeutic_category is not None:
        med.therapeutic_category = payload.therapeutic_category.strip()
    if payload.verification_status is not None:
        med.verification_status = payload.verification_status

    if med.ingredients:
        new_sig = build_formulation_signature(
            [(i.ingredient_name, i.strength_value, i.strength_unit) for i in med.ingredients],
            dosage_form=med.dosage_form,
            route=med.route,
            release_mechanism=med.release_mechanism,
        )
        dup = (
            db.query(MedicineCatalogue)
            .filter(
                MedicineCatalogue.formulation_signature == new_sig,
                MedicineCatalogue.id != med.id,
                MedicineCatalogue.deleted_at.is_(None),
            )
            .first()
        )
        if dup:
            raise HTTPException(
                status_code=409,
                detail={"code": "DUPLICATE_FORMULATION", "message": f"Equivalent formulation already exists: {dup.display_name}"},
            )
        med.formulation_signature = new_sig

    record_audit_log(
        db,
        action="MEDICINE_CATALOGUE_UPDATED",
        resource_type="MedicineCatalogue",
        resource_id=med.id,
        actor=admin,
        ip_address=get_client_ip(request),
        details={"display_name": med.display_name, "verification_status": med.verification_status.value},
    )
    db.commit()
    db.refresh(med)
    invalidate_catalogue_cache()
    return {
        "id": med.id,
        "display_name": med.display_name,
        "generic_name": med.generic_name,
        "dosage_form": med.dosage_form,
        "route": med.route,
        "release_mechanism": med.release_mechanism,
        "strength_summary": med.strength_summary,
        "verification_status": med.verification_status.value,
        "formulation_signature": med.formulation_signature,
    }


@router.delete("/medicines/{medicine_id}")
def admin_deactivate_medicine(
    medicine_id: str,
    request: Request,
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Soft-deactivate a catalogue medicine without breaking historical billing/inventory foreign keys."""
    med = (
        db.query(MedicineCatalogue)
        .filter(MedicineCatalogue.id == medicine_id, MedicineCatalogue.deleted_at.is_(None))
        .first()
    )
    if not med:
        raise HTTPException(status_code=404, detail={"code": "MEDICINE_NOT_FOUND", "message": "Catalogue medicine not found."})

    med.deleted_at = datetime.now(timezone.utc)
    record_audit_log(
        db,
        action="MEDICINE_CATALOGUE_DEACTIVATED",
        resource_type="MedicineCatalogue",
        resource_id=med.id,
        actor=admin,
        ip_address=get_client_ip(request),
        details={"display_name": med.display_name},
    )
    db.commit()
    invalidate_catalogue_cache()
    return {"id": med.id, "deactivated": True}


@router.get("/ai/metrics")
def get_ai_monitoring_metrics(
    _admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Aggregated AI monitoring metrics without exposing patient prescription PHI."""
    jobs = db.query(AIProcessingJob).order_by(AIProcessingJob.created_at.desc()).all()
    total = len(jobs)
    completed = sum(1 for j in jobs if j.status == AIJobStatus.COMPLETED)
    review_req = sum(1 for j in jobs if j.status == AIJobStatus.REVIEW_REQUIRED)
    failed = sum(1 for j in jobs if j.status == AIJobStatus.FAILED)
    total_corrections = sum(len(j.user_corrections or []) for j in jobs)

    ocr_scores = []
    match_scores = []
    for j in jobs:
        for line_scores in (j.confidence_scores or {}).values():
            if isinstance(line_scores, dict):
                if "ocr" in line_scores:
                    ocr_scores.append(line_scores["ocr"])
                if "matching" in line_scores:
                    match_scores.append(line_scores["matching"])

    return {
        "total_ocr_jobs": total,
        "successful_extractions": completed,
        "low_confidence_or_review_required": review_req,
        "failed_jobs": failed,
        "patient_corrections_recorded": total_corrections,
        "avg_ocr_confidence": round(sum(ocr_scores) / len(ocr_scores), 3) if ocr_scores else 0.0,
        "avg_matching_confidence": round(sum(match_scores) / len(match_scores), 3) if match_scores else 0.0,
        "recent_jobs": [
            {
                "id": j.id,
                "provider_name": j.provider_name,
                "model_version": j.model_version,
                "status": j.status.value,
                "requires_professional_review": j.requires_professional_review,
                "correction_count": len(j.user_corrections or []),
                "processing_ms": j.processing_ms,
                "error_message": j.error_message,
                "created_at": j.created_at.isoformat(),
            }
            for j in jobs[:20]
        ],
    }


@router.get("/audit-logs")
def get_audit_logs(
    action: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    _admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    query = db.query(AuditLog).order_by(AuditLog.created_at.desc())
    if action and action.strip():
        query = query.filter(AuditLog.action.ilike(f"%{action.strip()}%"))
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                AuditLog.action.ilike(needle),
                AuditLog.resource_type.ilike(needle),
                AuditLog.resource_id.ilike(needle),
                AuditLog.actor_user_id.ilike(needle),
            )
        )
    logs = query.limit(limit).all()
    return {
        "items": [
            {
                "id": log.id,
                "actor_user_id": log.actor_user_id,
                "actor_role": log.actor_role,
                "action": log.action,
                "resource_type": log.resource_type,
                "resource_id": log.resource_id,
                "details": log.details,
                "created_at": log.created_at.isoformat(),
            }
            for log in logs
        ]
    }


@router.get("/monitoring")
def get_platform_monitoring(
    area: Optional[str] = Query(default=None, description="Optional city/area/PIN filter for pharmacy freshness"),
    _admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    pharmacies = (
        db.query(PharmacyProfile)
        .options(joinedload(PharmacyProfile.location))
        .filter(PharmacyProfile.deleted_at.is_(None))
        .all()
    )
    if area and area.strip():
        q_area = area.strip().lower()
        pharmacies = [
            p
            for p in pharmacies
            if p.location
            and q_area in f"{p.location.address_line_1} {p.location.city} {p.location.state} {p.location.postal_code}".lower()
        ]
    failed_jobs = (
        db.query(AIProcessingJob)
        .filter(AIProcessingJob.status == AIJobStatus.FAILED)
        .order_by(AIProcessingJob.created_at.desc())
        .limit(20)
        .all()
    )
    tickets = db.query(SupportTicket).order_by(SupportTicket.created_at.desc()).limit(25).all()

    return {
        "area_filter": area.strip() if area and area.strip() else None,
        "pharmacy_freshness_summary": [
            {
                "pharmacy_id": p.id,
                "pharmacy_name": p.name,
                "city": p.location.city if p.location else None,
                "state": p.location.state if p.location else None,
                "verification_status": p.verification_status.value.upper(),
                "stock_freshness_mode": p.stock_freshness_mode.value,
                "last_inventory_sync_at": p.last_inventory_sync_at.isoformat() if p.last_inventory_sync_at else None,
            }
            for p in pharmacies
        ],
        "system_errors": [
            {
                "id": f.id,
                "provider_name": f.provider_name,
                "error_message": f.error_message,
                "created_at": f.created_at.isoformat(),
            }
            for f in failed_jobs
        ],
        "support_tickets": [
            {
                "id": t.id,
                "category": t.category,
                "subject": t.subject,
                "status": t.status.value,
                "created_at": t.created_at.isoformat(),
            }
            for t in tickets
        ],
    }
