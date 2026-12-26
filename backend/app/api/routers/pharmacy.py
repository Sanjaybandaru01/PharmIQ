"""Pharmacy owner endpoints: registration, profile, inventory, low stock, analytics, settings."""

import logging
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session, joinedload

from app.ai.availability_search import compute_effective_freshness
from app.ai.demand_analytics import get_pharmacy_inventory_analytics
from app.core.deps import get_owner_pharmacy, require_roles
from app.core.storage import get_storage_provider
from app.db.session import get_db
from app.models.enums import (
    InventoryTxnType,
    PharmacyVerificationStatus,
    StockFreshness,
    StockStatus,
    UserRole,
)
from app.models.medicine import (
    InventoryBatch,
    InventoryItem,
    InventoryTransaction,
    MedicineBrand,
    MedicineCatalogue,
)
from app.models.pharmacy import (
    PharmacyLicence,
    PharmacyLocation,
    PharmacyMembership,
    PharmacyProfile,
)
from app.models.user import User
from app.schemas.pharmacy import (
    InventoryCreateRequest,
    InventoryPatchRequest,
    PharmacyRegisterRequest,
    PharmacySettingsUpdate,
)
from app.services.audit import record_audit_log
from app.services.inventory import import_inventory_csv, refresh_stock_status
from app.services.sales_analytics import get_sales_overview

logger = logging.getLogger("pharmiq.pharmacy.inventory")
router = APIRouter(prefix="/pharmacy", tags=["Pharmacy Owner"])


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register_pharmacy(
    name: str = Form(...),
    owner_name: str = Form(...),
    contact_number: str = Form(...),
    email: str = Form(...),
    address_line_1: str = Form(...),
    address_line_2: Optional[str] = Form(default=None),
    city: str = Form(...),
    state: str = Form(...),
    postal_code: str = Form(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    licence_number: str = Form(...),
    licence_type: str = Form(default="RETAIL_DRUG_LICENCE"),
    issuing_authority: str = Form(default="State Drug Control Department"),
    business_registration_number: Optional[str] = Form(default=None),
    gstin: Optional[str] = Form(default=None),
    description: Optional[str] = Form(default=None),
    licence_document: Optional[UploadFile] = File(default=None),
    current_user: User = Depends(require_roles(UserRole.PHARMACY_OWNER)),
    db: Session = Depends(get_db),
):
    """Register a pharmacy profile + licence for admin verification (remains PENDING)."""
    existing_mem = db.query(PharmacyMembership).filter(PharmacyMembership.user_id == current_user.id).first()
    if existing_mem:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "PHARMACY_ALREADY_REGISTERED", "message": "This owner account already has a registered pharmacy."},
        )

    dup_lic = db.query(PharmacyLicence).filter(PharmacyLicence.licence_number == licence_number.strip()).first()
    if dup_lic:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "LICENCE_EXISTS", "message": "This pharmacy licence number is already registered."},
        )

    doc_key = None
    if licence_document is not None:
        raw = await licence_document.read()
        if raw:
            storage = get_storage_provider()
            try:
                doc_key = storage.save_bytes("licences", current_user.id, licence_document.filename or "licence.pdf", raw)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail={"code": "INVALID_DOCUMENT", "message": str(exc)})

    pharmacy = PharmacyProfile(
        name=name.strip(),
        owner_name=owner_name.strip(),
        contact_number=contact_number.strip(),
        email=email.strip().lower(),
        business_registration_number=business_registration_number,
        gstin=gstin,
        description=description,
        operating_hours={"mon_sat": "08:30 - 22:00", "sun": "09:30 - 20:00"},
        hours_verified=False,
        verification_status=PharmacyVerificationStatus.PENDING,
        last_inventory_sync_at=datetime.now(timezone.utc),
    )
    db.add(pharmacy)
    db.flush()

    db.add(
        PharmacyLocation(
            pharmacy_id=pharmacy.id,
            address_line_1=address_line_1.strip(),
            address_line_2=address_line_2,
            city=city.strip(),
            state=state.strip(),
            postal_code=postal_code.strip(),
            latitude=latitude,
            longitude=longitude,
        )
    )
    db.add(
        PharmacyLicence(
            pharmacy_id=pharmacy.id,
            licence_number=licence_number.strip(),
            licence_type=licence_type,
            issuing_authority=issuing_authority,
            document_object_key=doc_key,
            verification_status=PharmacyVerificationStatus.PENDING,
        )
    )
    db.add(PharmacyMembership(user_id=current_user.id, pharmacy_id=pharmacy.id, membership_role="OWNER", is_primary=True))
    record_audit_log(
        db,
        action="PHARMACY_REGISTERED",
        resource_type="PharmacyProfile",
        resource_id=pharmacy.id,
        actor=current_user,
        details={"licence_number": licence_number.strip()},
    )
    db.commit()
    db.refresh(pharmacy)
    return {
        "id": pharmacy.id,
        "name": pharmacy.name,
        "verification_status": pharmacy.verification_status.value,
        "message": "Pharmacy registration submitted. Verification remains PENDING until admin review.",
    }


@router.post("/register-json", status_code=status.HTTP_201_CREATED)
def register_pharmacy_json(
    payload: PharmacyRegisterRequest,
    current_user: User = Depends(require_roles(UserRole.PHARMACY_OWNER)),
    db: Session = Depends(get_db),
):
    """JSON endpoint for pharmacy registration."""
    existing_mem = db.query(PharmacyMembership).filter(PharmacyMembership.user_id == current_user.id).first()
    if existing_mem:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "PHARMACY_ALREADY_REGISTERED", "message": "Owner already has a registered pharmacy."},
        )
    dup_lic = db.query(PharmacyLicence).filter(PharmacyLicence.licence_number == payload.licence_number.strip()).first()
    if dup_lic:
        raise HTTPException(status_code=409, detail={"code": "LICENCE_EXISTS", "message": "Licence number already exists."})

    pharmacy = PharmacyProfile(
        name=payload.name.strip(),
        owner_name=payload.owner_name.strip(),
        contact_number=payload.contact_number.strip(),
        email=payload.email.lower(),
        business_registration_number=payload.business_registration_number,
        gstin=payload.gstin,
        description=payload.description,
        operating_hours=payload.operating_hours,
        hours_verified=False,
        verification_status=PharmacyVerificationStatus.PENDING,
        last_inventory_sync_at=datetime.now(timezone.utc),
    )
    db.add(pharmacy)
    db.flush()

    db.add(
        PharmacyLocation(
            pharmacy_id=pharmacy.id,
            address_line_1=payload.address_line_1,
            address_line_2=payload.address_line_2,
            city=payload.city,
            state=payload.state,
            postal_code=payload.postal_code,
            latitude=payload.latitude,
            longitude=payload.longitude,
        )
    )
    db.add(
        PharmacyLicence(
            pharmacy_id=pharmacy.id,
            licence_number=payload.licence_number.strip(),
            licence_type=payload.licence_type,
            issuing_authority=payload.issuing_authority,
            verification_status=PharmacyVerificationStatus.PENDING,
        )
    )
    db.add(PharmacyMembership(user_id=current_user.id, pharmacy_id=pharmacy.id, membership_role="OWNER", is_primary=True))
    record_audit_log(
        db,
        action="PHARMACY_REGISTERED",
        resource_type="PharmacyProfile",
        resource_id=pharmacy.id,
        actor=current_user,
        details={"licence_number": payload.licence_number.strip()},
    )
    db.commit()
    return {
        "id": pharmacy.id,
        "name": pharmacy.name,
        "verification_status": pharmacy.verification_status.value,
        "message": "Pharmacy registration submitted and pending admin verification.",
    }


@router.put("/resubmit")
def resubmit_rejected_pharmacy(
    payload: PharmacySettingsUpdate,
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    """Allow an owner whose application was REJECTED to update details and resubmit as PENDING."""
    if pharmacy.verification_status != PharmacyVerificationStatus.REJECTED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "NOT_REJECTED",
                "message": "Only rejected pharmacy applications can be resubmitted.",
            },
        )
    if payload.name is not None:
        pharmacy.name = payload.name.strip()
    if payload.contact_number is not None:
        pharmacy.contact_number = payload.contact_number.strip()
    if payload.description is not None:
        pharmacy.description = payload.description
    if any(
        val is not None
        for val in (
            payload.address_line_1,
            payload.city,
            payload.state,
            payload.postal_code,
            payload.latitude,
            payload.longitude,
        )
    ):
        loc = db.query(PharmacyLocation).filter(PharmacyLocation.pharmacy_id == pharmacy.id).first()
        if loc:
            if payload.address_line_1 is not None:
                loc.address_line_1 = payload.address_line_1.strip()
            if payload.city is not None:
                loc.city = payload.city.strip()
            if payload.state is not None:
                loc.state = payload.state.strip()
            if payload.postal_code is not None:
                loc.postal_code = payload.postal_code.strip()
            if payload.latitude is not None:
                loc.latitude = payload.latitude
            if payload.longitude is not None:
                loc.longitude = payload.longitude

    pharmacy.verification_status = PharmacyVerificationStatus.PENDING
    pharmacy.rejection_reason = None
    pharmacy.verified_by_admin_id = None
    pharmacy.verified_at = None
    for lic in db.query(PharmacyLicence).filter(PharmacyLicence.pharmacy_id == pharmacy.id).all():
        lic.verification_status = PharmacyVerificationStatus.PENDING
        lic.review_notes = None
    db.commit()
    db.refresh(pharmacy)
    return {
        "id": pharmacy.id,
        "verification_status": pharmacy.verification_status.value.upper(),
        "message": "Pharmacy application resubmitted for admin verification.",
    }


@router.get("/dashboard")
def get_pharmacy_dashboard(
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    """Inventory overview metrics strictly from actual database records."""
    inv_items = (
        db.query(InventoryItem)
        .options(
            joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine),
            joinedload(InventoryItem.batches),
        )
        .filter(InventoryItem.pharmacy_id == pharmacy.id, InventoryItem.deleted_at.is_(None))
        .all()
    )
    loc = db.query(PharmacyLocation).filter(PharmacyLocation.pharmacy_id == pharmacy.id).first()

    low_stock_items = [i for i in inv_items if i.stock_status == StockStatus.LOW_STOCK]
    out_of_stock_items = [
        i for i in inv_items if i.stock_status in (StockStatus.OUT_OF_STOCK, StockStatus.UNAVAILABLE)
    ]
    fresh_count = sum(1 for i in inv_items if compute_effective_freshness(i) != StockFreshness.STALE)
    today_sales = get_sales_overview(db, pharmacy.id, period="today")

    today_dt = date.today()
    expiring_cutoff = today_dt + timedelta(days=30)
    expiring_alerts = []
    for inv in inv_items:
        for batch in inv.batches or []:
            if batch.quantity <= 0 or not batch.expiry_date:
                continue
            if batch.expiry_date <= expiring_cutoff:
                expiring_alerts.append({
                    "batch_id": batch.id,
                    "inventory_item_id": inv.id,
                    "brand_name": inv.brand.brand_name,
                    "medicine_name": inv.brand.medicine.display_name,
                    "batch_number": batch.batch_number,
                    "quantity": batch.quantity,
                    "expiry_date": batch.expiry_date.isoformat(),
                    "is_expired": batch.expiry_date < today_dt,
                })
    expiring_alerts.sort(key=lambda b: b["expiry_date"])

    return {
        "pharmacy": {
            "id": pharmacy.id,
            "name": pharmacy.name,
            "verification_status": pharmacy.verification_status.value.upper(),
            "rejection_reason": pharmacy.rejection_reason,
            "verified_by_admin_id": pharmacy.verified_by_admin_id,
            "verified_at": pharmacy.verified_at.isoformat() if pharmacy.verified_at else None,
            "stock_freshness_mode": pharmacy.stock_freshness_mode.value,
            "last_inventory_sync_at": pharmacy.last_inventory_sync_at.isoformat() if pharmacy.last_inventory_sync_at else None,
            "location": {
                "address_line_1": loc.address_line_1,
                "city": loc.city,
                "state": loc.state,
                "postal_code": loc.postal_code,
                "latitude": loc.latitude,
                "longitude": loc.longitude,
            }
            if loc
            else None,
        },
        "metrics": {
            "total_inventory_items": len(inv_items),
            "in_stock_medicines": sum(1 for i in inv_items if i.stock_status == StockStatus.IN_STOCK),
            "low_stock_medicines": len(low_stock_items),
            "out_of_stock_medicines": len(out_of_stock_items),
            "expiring_batches_count": len(expiring_alerts),
            "expired_batches_count": sum(1 for b in expiring_alerts if b["is_expired"]),
            "fresh_inventory_items": fresh_count,
            "today_sales_amount": today_sales["total_sales_amount"],
            "today_bills_count": today_sales["total_bills_generated"],
            "today_units_sold": today_sales["total_units_sold"],
        },
        "low_stock_alerts": [
            {
                "id": i.id,
                "brand_name": i.brand.brand_name,
                "medicine_name": i.brand.medicine.display_name,
                "available_quantity": i.available_quantity,
                "low_stock_threshold": i.low_stock_threshold,
                "stock_status": i.stock_status.value,
            }
            for i in (low_stock_items + out_of_stock_items)
        ],
        "expiring_alerts": expiring_alerts,
    }


def _serialize_inventory(item: InventoryItem) -> dict:
    return {
        "id": item.id,
        "medicine_id": item.brand.medicine_id,
        "brand_id": item.brand_id,
        "medicine_name": item.brand.medicine.display_name,
        "generic_name": item.brand.medicine.generic_name,
        "brand_name": item.brand.brand_name,
        "composition": ", ".join(
            f"{ing.ingredient_name} {ing.strength_value:g}{ing.strength_unit}"
            for ing in item.brand.medicine.ingredients
        ),
        "strength": item.brand.medicine.strength_summary,
        "dosage_form": item.brand.medicine.dosage_form,
        "gst_rate_pct": float(item.brand.medicine.gst_rate_pct or 0.0),
        "available_quantity": item.available_quantity,
        "low_stock_threshold": item.low_stock_threshold,
        "selling_price": float(item.selling_price),
        "mrp_reference_price": float(item.brand.mrp_reference_price),
        "stock_status": item.stock_status.value,
        "stock_freshness": compute_effective_freshness(item).value,
        "is_marked_unavailable": item.is_marked_unavailable,
        "last_confirmed_at": item.last_confirmed_at.isoformat(),
        "batches": [
            {
                "id": b.id,
                "batch_number": b.batch_number,
                "expiry_date": b.expiry_date.isoformat(),
                "quantity": b.quantity,
            }
            for b in sorted(item.batches, key=lambda x: x.expiry_date)
        ],
    }


@router.get("/inventory")
def list_pharmacy_inventory(
    q: Optional[str] = Query(default=None),
    stock_status: Optional[StockStatus] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(InventoryItem)
        .options(
            joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine).joinedload(MedicineCatalogue.ingredients),
            joinedload(InventoryItem.batches),
        )
        .filter(InventoryItem.pharmacy_id == pharmacy.id, InventoryItem.deleted_at.is_(None))
        .order_by(InventoryItem.updated_at.desc())
        .all()
    )
    filtered = []
    q_low = q.strip().lower() if q else None
    for r in rows:
        if stock_status and r.stock_status != stock_status:
            continue
        ing_text = " ".join(i.ingredient_name for i in r.brand.medicine.ingredients)
        if q_low and q_low not in f"{r.brand.brand_name} {r.brand.medicine.display_name} {r.brand.medicine.generic_name} {ing_text}".lower():
            continue
        filtered.append(_serialize_inventory(r))

    total = len(filtered)
    start = (page - 1) * page_size
    page_items = filtered[start : start + page_size]
    logger.info(
        "INVENTORY_LIST_RESPONSE pharmacy_id=%s db_rows=%d filtered_total=%d returned_count=%d",
        pharmacy.id,
        len(rows),
        total,
        len(page_items),
    )
    return {"total": total, "page": page, "page_size": page_size, "items": page_items}


@router.post("/inventory", status_code=status.HTTP_201_CREATED)
def add_inventory_item(
    payload: InventoryCreateRequest,
    current_user: User = Depends(require_roles(UserRole.PHARMACY_OWNER)),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    brand = db.get(MedicineBrand, payload.brand_id)
    if not brand or brand.deleted_at is not None:
        raise HTTPException(status_code=404, detail={"code": "BRAND_NOT_FOUND", "message": "Medicine brand not found in catalogue."})

    existing = (
        db.query(InventoryItem)
        .filter(InventoryItem.pharmacy_id == pharmacy.id, InventoryItem.brand_id == payload.brand_id, InventoryItem.deleted_at.is_(None))
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail={"code": "INVENTORY_EXISTS", "message": "This brand is already in your inventory; use PATCH to update."})

    now = datetime.now(timezone.utc)
    item = InventoryItem(
        pharmacy_id=pharmacy.id,
        brand_id=payload.brand_id,
        available_quantity=payload.available_quantity,
        low_stock_threshold=payload.low_stock_threshold,
        selling_price=payload.selling_price,
        stock_freshness=payload.stock_freshness,
        last_confirmed_at=now,
    )
    refresh_stock_status(item)
    db.add(item)
    db.flush()

    if payload.batch_number and payload.expiry_date:
        db.add(
            InventoryBatch(
                inventory_item_id=item.id,
                batch_number=payload.batch_number.strip(),
                expiry_date=payload.expiry_date,
                quantity=payload.available_quantity,
            )
        )

    db.add(
        InventoryTransaction(
            inventory_item_id=item.id,
            medicine_id=brand.medicine_id,
            pharmacy_id=pharmacy.id,
            actor_user_id=current_user.id,
            txn_type=InventoryTxnType.STOCK_IN,
            quantity_delta=payload.available_quantity,
            previous_stock=0,
            balance_after=payload.available_quantity,
            notes="Initial stock added",
        )
    )
    pharmacy.last_inventory_sync_at = now
    db.commit()

    loaded = (
        db.query(InventoryItem)
        .options(
            joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine).joinedload(MedicineCatalogue.ingredients),
            joinedload(InventoryItem.batches),
        )
        .filter(InventoryItem.id == item.id)
        .first()
    )
    return _serialize_inventory(loaded)


@router.patch("/inventory/{inventory_id}")
def update_inventory_item(
    inventory_id: str,
    payload: InventoryPatchRequest,
    current_user: User = Depends(require_roles(UserRole.PHARMACY_OWNER)),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    item = (
        db.query(InventoryItem)
        .options(
            joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine).joinedload(MedicineCatalogue.ingredients),
            joinedload(InventoryItem.batches),
        )
        .filter(InventoryItem.id == inventory_id, InventoryItem.pharmacy_id == pharmacy.id, InventoryItem.deleted_at.is_(None))
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail={"code": "INVENTORY_NOT_FOUND", "message": "Inventory item not found in your pharmacy."})

    now = datetime.now(timezone.utc)
    if payload.available_quantity is not None:
        prev_qty = item.available_quantity
        delta = payload.available_quantity - prev_qty
        item.available_quantity = payload.available_quantity
        db.add(
            InventoryTransaction(
                inventory_item_id=item.id,
                medicine_id=item.brand.medicine_id,
                pharmacy_id=pharmacy.id,
                actor_user_id=current_user.id,
                txn_type=InventoryTxnType.ADJUSTMENT,
                quantity_delta=delta,
                previous_stock=prev_qty,
                balance_after=item.available_quantity,
                notes=payload.notes or "Owner inventory adjustment",
            )
        )

    if payload.low_stock_threshold is not None:
        item.low_stock_threshold = payload.low_stock_threshold
    if payload.selling_price is not None:
        item.selling_price = payload.selling_price
    if payload.is_marked_unavailable is not None:
        item.is_marked_unavailable = payload.is_marked_unavailable
    if payload.stock_freshness is not None:
        item.stock_freshness = payload.stock_freshness

    if payload.batch_number and payload.expiry_date:
        batch = next((b for b in item.batches if b.batch_number == payload.batch_number.strip()), None)
        if batch:
            batch.expiry_date = payload.expiry_date
            batch.quantity = item.available_quantity
        else:
            db.add(
                InventoryBatch(
                    inventory_item_id=item.id,
                    batch_number=payload.batch_number.strip(),
                    expiry_date=payload.expiry_date,
                    quantity=item.available_quantity,
                )
            )

    item.last_confirmed_at = now
    pharmacy.last_inventory_sync_at = now
    refresh_stock_status(item)
    db.commit()
    db.refresh(item)
    return _serialize_inventory(item)


@router.post("/inventory/import")
async def bulk_import_inventory_csv(
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles(UserRole.PHARMACY_OWNER)),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    """Bulk import or update inventory from CSV with full row validation and diagnostics."""
    raw_bytes = await file.read()
    return import_inventory_csv(
        raw_bytes=raw_bytes,
        filename=file.filename or "upload.csv",
        pharmacy=pharmacy,
        actor=current_user,
        db=db,
    )


@router.get("/analytics")
def get_pharmacy_analytics(
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    return get_pharmacy_inventory_analytics(db, pharmacy.id)


@router.get("/settings")
def get_pharmacy_settings(
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    lic = db.query(PharmacyLicence).filter(PharmacyLicence.pharmacy_id == pharmacy.id).first()
    return {
        "id": pharmacy.id,
        "name": pharmacy.name,
        "owner_name": pharmacy.owner_name,
        "contact_number": pharmacy.contact_number,
        "email": pharmacy.email,
        "description": pharmacy.description,
        "operating_hours": pharmacy.operating_hours,
        "hours_verified": pharmacy.hours_verified,
        "verification_status": pharmacy.verification_status.value,
        "stock_freshness_mode": pharmacy.stock_freshness_mode.value,
        "notification_preferences": pharmacy.notification_preferences,
        "location": {
            "address_line_1": pharmacy.location.address_line_1,
            "city": pharmacy.location.city,
            "state": pharmacy.location.state,
            "postal_code": pharmacy.location.postal_code,
            "latitude": pharmacy.location.latitude,
            "longitude": pharmacy.location.longitude,
        }
        if pharmacy.location
        else None,
        "licence": {
            "licence_number": lic.licence_number,
            "licence_type": lic.licence_type,
            "issuing_authority": lic.issuing_authority,
            "verification_status": lic.verification_status.value,
        }
        if lic
        else None,
    }


@router.patch("/settings")
def update_pharmacy_settings(
    payload: PharmacySettingsUpdate,
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    if payload.name is not None:
        pharmacy.name = payload.name.strip()
    if payload.contact_number is not None:
        pharmacy.contact_number = payload.contact_number.strip()
    if payload.description is not None:
        pharmacy.description = payload.description
    if payload.operating_hours is not None:
        pharmacy.operating_hours = payload.operating_hours
    if payload.stock_freshness_mode is not None:
        pharmacy.stock_freshness_mode = payload.stock_freshness_mode
    if payload.notification_preferences is not None:
        pharmacy.notification_preferences = payload.notification_preferences

    if any(
        val is not None
        for val in (
            payload.address_line_1,
            payload.city,
            payload.state,
            payload.postal_code,
            payload.latitude,
            payload.longitude,
        )
    ):
        loc = db.query(PharmacyLocation).filter(PharmacyLocation.pharmacy_id == pharmacy.id).first()
        if not loc:
            loc = PharmacyLocation(
                pharmacy_id=pharmacy.id,
                address_line_1=payload.address_line_1 or "",
                city=payload.city or "",
                state=payload.state or "",
                postal_code=payload.postal_code or "",
                latitude=payload.latitude if payload.latitude is not None else 0.0,
                longitude=payload.longitude if payload.longitude is not None else 0.0,
            )
            db.add(loc)
        else:
            if payload.address_line_1 is not None:
                loc.address_line_1 = payload.address_line_1.strip()
            if payload.city is not None:
                loc.city = payload.city.strip()
            if payload.state is not None:
                loc.state = payload.state.strip()
            if payload.postal_code is not None:
                loc.postal_code = payload.postal_code.strip()
            if payload.latitude is not None:
                loc.latitude = payload.latitude
            if payload.longitude is not None:
                loc.longitude = payload.longitude

    db.commit()
    return {"message": "Pharmacy settings updated."}
