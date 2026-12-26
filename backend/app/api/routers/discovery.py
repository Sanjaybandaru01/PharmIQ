"""Medicine search and nearby pharmacy availability discovery endpoints."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.ai.availability_search import (
    compute_effective_freshness,
    find_nearby_verified_pharmacies,
    search_medicine_offers,
)
from app.core.cache import public_reference_cache
from app.db.session import get_db
from app.models.enums import CatalogueVerificationStatus, PharmacyVerificationStatus, StockStatus
from app.models.medicine import InventoryItem, MedicineBrand, MedicineCatalogue
from app.models.pharmacy import PharmacyProfile

router = APIRouter(tags=["Discovery & Availability"])


@router.get("/medicines/search")
def search_medicines(
    q: Optional[str] = Query(default=None),
    medicine_id: Optional[str] = Query(default=None),
    medicine_ids: Optional[str] = Query(default=None, description="Comma-separated medicine IDs from confirmed prescription"),
    lat: Optional[float] = Query(default=None, ge=-90.0, le=90.0),
    lng: Optional[float] = Query(default=None, ge=-180.0, le=180.0),
    radius_km: float = Query(default=50.0, ge=1.0, le=500.0),
    availability: str = Query(default="all", pattern="^(all|in_stock|out_of_stock)$"),
    sort_by: str = Query(default="distance_asc", pattern="^(distance_asc|distance_desc|price_asc|price_desc)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """Search medicines and nearby pharmacy availability using real database records."""
    parsed_ids = None
    if medicine_ids:
        parsed_ids = [x.strip() for x in medicine_ids.split(",") if x.strip()]
    elif medicine_id:
        parsed_ids = [medicine_id.strip()]

    all_offers = search_medicine_offers(
        db,
        query_text=q,
        medicine_ids=parsed_ids,
        latitude=lat,
        longitude=lng,
        radius_km=radius_km,
        availability=availability,
        sort_by=sort_by,
    )
    total = len(all_offers)
    start = (page - 1) * page_size
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": all_offers[start : start + page_size],
    }


@router.get("/medicines/catalogue")
def list_verified_catalogue(
    q: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """List verified medicines and brands from the PHARMIQ catalogue."""
    cache_key = None
    if not q and not category:
        cache_key = "catalogue:verified_all"
        cached = public_reference_cache.get(cache_key)
        if cached is not None:
            return cached

    meds = (
        db.query(MedicineCatalogue)
        .options(
            joinedload(MedicineCatalogue.ingredients),
            joinedload(MedicineCatalogue.brands).joinedload(MedicineBrand.manufacturer),
        )
        .filter(
            MedicineCatalogue.deleted_at.is_(None),
            MedicineCatalogue.verification_status == CatalogueVerificationStatus.VERIFIED,
        )
        .order_by(MedicineCatalogue.display_name.asc())
        .all()
    )
    results = []
    q_low = q.strip().lower() if q else None
    for m in meds:
        if category and category.lower() not in m.therapeutic_category.lower():
            continue
        if q_low and q_low not in f"{m.display_name} {m.generic_name}".lower():
            continue
        results.append({
            "id": m.id,
            "generic_name": m.generic_name,
            "display_name": m.display_name,
            "dosage_form": m.dosage_form,
            "route": m.route,
            "release_mechanism": m.release_mechanism,
            "strength_summary": m.strength_summary,
            "therapeutic_category": m.therapeutic_category,
            "requires_prescription": m.requires_prescription,
            "ingredients": [
                {
                    "ingredient_name": i.ingredient_name,
                    "strength_value": i.strength_value,
                    "strength_unit": i.strength_unit,
                }
                for i in m.ingredients
            ],
            "brands": [
                {
                    "id": b.id,
                    "brand_name": b.brand_name,
                    "manufacturer": b.manufacturer.name if b.manufacturer else None,
                    "pack_size": b.pack_size,
                    "mrp_reference_price": float(b.mrp_reference_price),
                }
                for b in m.brands
                if b.deleted_at is None
            ],
        })
    payload = {"total": len(results), "items": results}
    if cache_key:
        public_reference_cache.set(cache_key, payload, ttl_seconds=60)
    return payload


@router.get("/pharmacies/nearby")
def get_nearby_pharmacies(
    lat: Optional[float] = Query(default=None, ge=-90.0, le=90.0),
    lng: Optional[float] = Query(default=None, ge=-180.0, le=180.0),
    radius_km: float = Query(default=50.0, ge=1.0, le=500.0),
    city: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """Discover approved nearby pharmacies sorted by actual distance."""
    nearby = find_nearby_verified_pharmacies(db, latitude=lat, longitude=lng, radius_km=radius_km, city=city)
    if not nearby:
        return {"total": 0, "items": []}

    pharmacy_ids = [ph.id for ph, _ in nearby]
    stock_counts_rows = (
        db.query(InventoryItem.pharmacy_id, func.count(InventoryItem.id))
        .filter(
            InventoryItem.pharmacy_id.in_(pharmacy_ids),
            InventoryItem.deleted_at.is_(None),
            InventoryItem.is_marked_unavailable.is_(False),
            InventoryItem.available_quantity > 0,
        )
        .group_by(InventoryItem.pharmacy_id)
        .all()
    )
    stock_counts = {row[0]: int(row[1]) for row in stock_counts_rows}

    items = []
    for ph, dist in nearby:
        items.append({
            "id": ph.id,
            "name": ph.name,
            "distance_km": dist,
            "address": f"{ph.location.address_line_1}, {ph.location.city}, {ph.location.state} {ph.location.postal_code}",
            "city": ph.location.city,
            "latitude": ph.location.latitude,
            "longitude": ph.location.longitude,
            "contact_number": ph.contact_number,
            "operating_hours": ph.operating_hours if ph.hours_verified else None,
            "hours_verified": ph.hours_verified,
            "stock_freshness": ph.stock_freshness_mode.value,
            "last_inventory_sync_at": ph.last_inventory_sync_at.isoformat() if ph.last_inventory_sync_at else None,
            "available_medicine_count": stock_counts.get(ph.id, 0),
        })
    return {"total": len(items), "items": items}


@router.get("/pharmacies/{pharmacy_id}")
def get_pharmacy_public_detail(pharmacy_id: str, db: Session = Depends(get_db)):
    """Public pharmacy profile and inventory for an approved pharmacy."""
    ph = (
        db.query(PharmacyProfile)
        .options(joinedload(PharmacyProfile.location))
        .filter(
            PharmacyProfile.id == pharmacy_id,
            PharmacyProfile.deleted_at.is_(None),
            PharmacyProfile.verification_status == PharmacyVerificationStatus.APPROVED,
        )
        .first()
    )
    if not ph:
        raise HTTPException(status_code=404, detail={"code": "PHARMACY_NOT_FOUND", "message": "Approved pharmacy not found."})

    inv_rows = (
        db.query(InventoryItem)
        .options(joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine))
        .filter(InventoryItem.pharmacy_id == ph.id, InventoryItem.deleted_at.is_(None))
        .all()
    )
    inventory = []
    for inv in inv_rows:
        avail = 0 if inv.is_marked_unavailable else max(0, inv.available_quantity)
        inventory.append({
            "inventory_item_id": inv.id,
            "medicine_id": inv.brand.medicine_id,
            "medicine_name": inv.brand.medicine.display_name,
            "strength": inv.brand.medicine.strength_summary,
            "dosage_form": inv.brand.medicine.dosage_form,
            "brand_name": inv.brand.brand_name,
            "pack_size": inv.brand.pack_size,
            "price": float(inv.selling_price),
            "available_quantity": avail,
            "stock_status": StockStatus.UNAVAILABLE.value if inv.is_marked_unavailable else inv.stock_status.value,
            "stock_freshness": compute_effective_freshness(inv).value,
            "last_confirmed_at": inv.last_confirmed_at.isoformat(),
        })
    return {
        "id": ph.id,
        "name": ph.name,
        "description": ph.description,
        "contact_number": ph.contact_number,
        "operating_hours": ph.operating_hours if ph.hours_verified else None,
        "hours_verified": ph.hours_verified,
        "stock_freshness": ph.stock_freshness_mode.value,
        "location": {
            "address": f"{ph.location.address_line_1}, {ph.location.city}, {ph.location.state}",
            "city": ph.location.city,
            "latitude": ph.location.latitude,
            "longitude": ph.location.longitude,
        }
        if ph.location
        else None,
        "inventory": inventory,
    }
