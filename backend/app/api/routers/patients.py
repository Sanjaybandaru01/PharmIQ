"""Patient profile, consents, saved pharmacies, support tickets, and account deletion."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.core.deps import get_client_ip, require_roles
from app.db.session import get_db
from app.models.enums import AccountStatus, UserRole
from app.models.operations import SupportTicket
from app.models.pharmacy import PharmacyProfile
from app.models.prescription import Prescription
from app.models.user import PatientProfile, User, UserConsent
from app.schemas.auth import ConsentUpdateRequest, PatientProfileUpdate, SupportTicketCreate
from app.services.audit import record_audit_log

router = APIRouter(prefix="/patients", tags=["Patient"])


@router.get("/me")
def get_patient_me(
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    """Return patient profile, saved pharmacies, prescription count, and consents."""
    profile = db.query(PatientProfile).filter(PatientProfile.user_id == current_user.id).first()
    if not profile:
        profile = PatientProfile(user_id=current_user.id, saved_addresses=[], saved_pharmacy_ids=[], recent_searches=[])
        db.add(profile)
        db.commit()
        db.refresh(profile)

    saved_pharmacies = []
    if profile.saved_pharmacy_ids:
        ph_rows = db.query(PharmacyProfile).filter(PharmacyProfile.id.in_(profile.saved_pharmacy_ids)).all()
        saved_pharmacies = [
            {
                "id": p.id,
                "name": p.name,
                "city": p.location.city if p.location else None,
                "address": p.location.address_line_1 if p.location else None,
            }
            for p in ph_rows
        ]

    rx_count = db.query(Prescription).filter(Prescription.patient_user_id == current_user.id).count()
    consents = db.query(UserConsent).filter(UserConsent.user_id == current_user.id).all()

    return {
        "user": {
            "id": current_user.id,
            "full_name": current_user.full_name,
            "email": current_user.email,
            "mobile_number": current_user.mobile_number,
            "role": current_user.role.value,
            "status": current_user.status.value,
            "is_email_verified": current_user.is_email_verified,
            "is_mobile_verified": current_user.is_mobile_verified,
        },
        "profile": {
            "patient_id": current_user.id,
            "default_city": profile.default_city,
            "selected_latitude": profile.selected_latitude,
            "selected_longitude": profile.selected_longitude,
            "selected_address": profile.selected_address,
            "saved_addresses": profile.saved_addresses,
            "saved_pharmacy_ids": profile.saved_pharmacy_ids,
            "saved_pharmacies": saved_pharmacies,
            "allergies_note": profile.allergies_note,
        },
        "summary": {
            "total_prescriptions": rx_count,
        },
        "consents": [
            {
                "id": c.id,
                "consent_type": c.consent_type,
                "consent_version": c.consent_version,
                "granted": c.granted,
                "updated_at": c.updated_at.isoformat(),
            }
            for c in consents
        ],
    }


@router.patch("/me")
def update_patient_me(
    payload: PatientProfileUpdate,
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    profile = db.query(PatientProfile).filter(PatientProfile.user_id == current_user.id).first()
    if not profile:
        profile = PatientProfile(user_id=current_user.id)
        db.add(profile)

    if payload.full_name is not None:
        current_user.full_name = payload.full_name.strip()
    if payload.default_city is not None:
        profile.default_city = payload.default_city.strip()
    if payload.selected_latitude is not None:
        profile.selected_latitude = payload.selected_latitude
    if payload.selected_longitude is not None:
        profile.selected_longitude = payload.selected_longitude
    if payload.selected_address is not None:
        profile.selected_address = payload.selected_address.strip()
    if payload.saved_addresses is not None:
        profile.saved_addresses = payload.saved_addresses
    if payload.saved_pharmacy_ids is not None:
        profile.saved_pharmacy_ids = payload.saved_pharmacy_ids
    if payload.allergies_note is not None:
        profile.allergies_note = payload.allergies_note

    db.commit()
    return {
        "message": "Profile updated successfully.",
        "location": {
            "patient_id": current_user.id,
            "selected_latitude": profile.selected_latitude,
            "selected_longitude": profile.selected_longitude,
            "selected_address": profile.selected_address,
            "default_city": profile.default_city,
        },
    }


@router.post("/me/consents")
def update_consent(
    payload: ConsentUpdateRequest,
    request: Request,
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    consent = (
        db.query(UserConsent)
        .filter(UserConsent.user_id == current_user.id, UserConsent.consent_type == payload.consent_type)
        .first()
    )
    now = datetime.now(timezone.utc)
    if consent:
        consent.granted = payload.granted
        consent.revoked_at = None if payload.granted else now
    else:
        consent = UserConsent(
            user_id=current_user.id,
            consent_type=payload.consent_type,
            granted=payload.granted,
            ip_address=get_client_ip(request),
            revoked_at=None if payload.granted else now,
        )
        db.add(consent)
    record_audit_log(
        db,
        action="PATIENT_CONSENT_UPDATED",
        resource_type="UserConsent",
        resource_id=current_user.id,
        actor=current_user,
        details={"consent_type": payload.consent_type, "granted": payload.granted},
    )
    db.commit()
    return {"message": "Consent preference saved."}


@router.post("/me/deletion-request")
def request_account_deletion(
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    current_user.status = AccountStatus.DELETION_REQUESTED
    record_audit_log(
        db,
        action="ACCOUNT_DELETION_REQUESTED",
        resource_type="User",
        resource_id=current_user.id,
        actor=current_user,
    )
    db.commit()
    return {
        "status": current_user.status.value,
        "message": "Your account deletion request has been logged for compliance processing.",
    }


@router.post("/support-tickets", status_code=status.HTTP_201_CREATED)
def create_support_ticket(
    payload: SupportTicketCreate,
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    ticket = SupportTicket(
        user_id=current_user.id,
        category=payload.category,
        subject=payload.subject,
        description=payload.description,
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return {"id": ticket.id, "status": ticket.status.value, "subject": ticket.subject}


@router.get("/support-tickets")
def list_my_tickets(
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
    db: Session = Depends(get_db),
):
    tickets = (
        db.query(SupportTicket)
        .filter(SupportTicket.user_id == current_user.id)
        .order_by(SupportTicket.created_at.desc())
        .all()
    )
    return [
        {
            "id": t.id,
            "category": t.category,
            "subject": t.subject,
            "description": t.description,
            "status": t.status.value,
            "resolution_notes": t.resolution_notes,
            "created_at": t.created_at.isoformat(),
        }
        for t in tickets
    ]
