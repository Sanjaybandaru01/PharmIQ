"""5. Pharmacy Availability & Spatial Search Service."""

from datetime import datetime, timedelta, timezone
import math
from typing import List, Optional

from sqlalchemy.orm import Session, joinedload

from app.ai.normalisation_service import (
    normalize_dosage_form,
    normalize_ingredient_name,
    normalize_release_mechanism,
    parse_strength_tokens,
)
from app.models.enums import (
    PharmacyVerificationStatus,
    StockFreshness,
    StockStatus,
)
from app.models.medicine import InventoryItem, MedicineBrand, MedicineCatalogue
from app.models.pharmacy import PharmacyLocation, PharmacyProfile
from app.models.prescription import PrescriptionItem

STALE_THRESHOLD_HOURS = 48


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute great-circle distance in kilometers between two WGS84 coordinates."""
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lam = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lam / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)


def compute_effective_freshness(item: InventoryItem) -> StockFreshness:
    """Distinguish POS_SYNCHRONISED, OWNER_CONFIRMED, and STALE inventory."""
    now = datetime.now(timezone.utc)
    confirmed_at = item.last_confirmed_at
    if confirmed_at.tzinfo is None:
        confirmed_at = confirmed_at.replace(tzinfo=timezone.utc)
    if now - confirmed_at > timedelta(hours=STALE_THRESHOLD_HOURS):
        return StockFreshness.STALE
    return item.stock_freshness


def find_nearby_verified_pharmacies(
    db: Session,
    *,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    radius_km: float = 25.0,
    city: Optional[str] = None,
) -> List[tuple[PharmacyProfile, Optional[float]]]:
    """Return approved, active pharmacies sorted by actual distance when coordinates are given."""
    pharmacies = (
        db.query(PharmacyProfile)
        .options(joinedload(PharmacyProfile.location))
        .filter(
            PharmacyProfile.deleted_at.is_(None),
            PharmacyProfile.verification_status == PharmacyVerificationStatus.APPROVED,
        )
        .all()
    )
    has_coords = latitude is not None and longitude is not None
    results: List[tuple[PharmacyProfile, Optional[float]]] = []
    for ph in pharmacies:
        if not ph.location:
            continue
        if city and city.strip().lower() not in ph.location.city.lower():
            continue
        if has_coords:
            dist = haversine_km(latitude, longitude, ph.location.latitude, ph.location.longitude)
            if dist <= radius_km:
                results.append((ph, dist))
        else:
            results.append((ph, None))
    results.sort(key=lambda pair: (pair[1] if pair[1] is not None else float("inf"), pair[0].name))
    return results


def search_medicine_offers(
    db: Session,
    *,
    query_text: Optional[str] = None,
    medicine_ids: Optional[List[str]] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    radius_km: float = 25.0,
    availability: str = "all",  # all | in_stock | out_of_stock
    sort_by: str = "distance_asc",  # distance_asc | distance_desc | price_asc | price_desc
) -> List[dict]:
    """Search verified medicine inventory across nearby approved pharmacies."""
    id_set = set(medicine_ids) if medicine_ids else None
    has_coords = latitude is not None and longitude is not None

    q_stmt = (
        db.query(InventoryItem)
        .join(InventoryItem.pharmacy)
        .join(PharmacyProfile.location)
        .join(InventoryItem.brand)
        .join(MedicineBrand.medicine)
        .options(
            joinedload(InventoryItem.pharmacy).joinedload(PharmacyProfile.location),
            joinedload(InventoryItem.brand).joinedload(MedicineBrand.manufacturer),
            joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine).joinedload(MedicineCatalogue.ingredients),
        )
        .filter(
            InventoryItem.deleted_at.is_(None),
            PharmacyProfile.deleted_at.is_(None),
            PharmacyProfile.verification_status == PharmacyVerificationStatus.APPROVED,
        )
    )
    if id_set is not None:
        q_stmt = q_stmt.filter(MedicineCatalogue.id.in_(id_set))
    if availability == "in_stock":
        q_stmt = q_stmt.filter(
            InventoryItem.is_marked_unavailable.is_(False),
            InventoryItem.available_quantity > 0,
        )
    if has_coords:
        lat_delta = radius_km / 111.0 + 0.05
        cos_lat = max(0.2, math.cos(math.radians(latitude)))
        lng_delta = radius_km / (111.0 * cos_lat) + 0.05
        q_stmt = q_stmt.filter(
            PharmacyLocation.latitude >= latitude - lat_delta,
            PharmacyLocation.latitude <= latitude + lat_delta,
            PharmacyLocation.longitude >= longitude - lng_delta,
            PharmacyLocation.longitude <= longitude + lng_delta,
        )

    items = q_stmt.all()

    offers: List[dict] = []
    q_lower = query_text.strip().lower() if query_text else None
    for item in items:
        ph = item.pharmacy
        if not ph.location:
            continue
        if has_coords:
            dist: Optional[float] = haversine_km(latitude, longitude, ph.location.latitude, ph.location.longitude)
            if dist > radius_km:
                continue
        else:
            dist = None

        brand = item.brand
        med = brand.medicine

        if id_set is not None:
            if med.id not in id_set:
                continue
        elif q_lower:
            ingredient_names = " ".join(i.ingredient_name.lower() for i in med.ingredients)
            searchable = f"{med.generic_name} {med.display_name} {brand.brand_name} {ingredient_names}".lower()
            if q_lower not in searchable:
                continue

        available = 0 if item.is_marked_unavailable else max(0, item.available_quantity)
        if item.is_marked_unavailable:
            status = StockStatus.UNAVAILABLE
        elif available == 0:
            status = StockStatus.OUT_OF_STOCK
        elif available <= item.low_stock_threshold:
            status = StockStatus.LOW_STOCK
        else:
            status = StockStatus.IN_STOCK

        is_in_stock = available > 0 and not item.is_marked_unavailable
        if availability == "in_stock" and not is_in_stock:
            continue
        if availability == "out_of_stock" and is_in_stock:
            continue

        price = float(item.selling_price)
        freshness = compute_effective_freshness(item)

        offers.append({
            "inventory_item_id": item.id,
            "medicine_id": med.id,
            "medicine_name": med.display_name,
            "generic_name": med.generic_name,
            "active_ingredients": [
                f"{i.ingredient_name} {i.strength_value:g}{i.strength_unit}" for i in med.ingredients
            ],
            "strength": med.strength_summary,
            "dosage_form": med.dosage_form,
            "release_mechanism": med.release_mechanism,
            "requires_prescription": med.requires_prescription,
            "brand_id": brand.id,
            "brand_name": brand.brand_name,
            "manufacturer": brand.manufacturer.name if brand.manufacturer else None,
            "pack_size": brand.pack_size,
            "pharmacy_id": ph.id,
            "pharmacy_name": ph.name,
            "pharmacy_address": f"{ph.location.address_line_1}, {ph.location.city}",
            "pharmacy_lat": ph.location.latitude,
            "pharmacy_lng": ph.location.longitude,
            "price": price,
            "available_quantity": available,
            "stock_freshness": freshness.value,
            "distance_km": dist,
            "availability_status": status.value,
            "availability_message": (
                "Currently unavailable at this pharmacy." if not is_in_stock else None
            ),
            "last_confirmed_at": item.last_confirmed_at.isoformat(),
        })

    if sort_by == "price_asc":
        offers.sort(key=lambda x: (x["price"], x["distance_km"] if x["distance_km"] is not None else float("inf")))
    elif sort_by == "price_desc":
        offers.sort(key=lambda x: (-x["price"], x["distance_km"] if x["distance_km"] is not None else float("inf")))
    elif sort_by == "distance_desc":
        offers.sort(key=lambda x: (-(x["distance_km"] if x["distance_km"] is not None else -1.0), x["price"]))
    else:
        offers.sort(key=lambda x: (x["distance_km"] if x["distance_km"] is not None else float("inf"), x["price"]))

    return offers


def _inv_matches_rx_item(inv: InventoryItem, rx_item: PrescriptionItem) -> tuple[bool, bool]:
    """Return (is_exact_match, is_same_ingredient_alternative) without unsafe substitution."""
    brand = inv.brand
    med = brand.medicine

    # 1. Direct matched_medicine_id check
    if rx_item.matched_medicine_id and med.id == rx_item.matched_medicine_id:
        return True, False

    rx_name_raw = (rx_item.active_ingredient or rx_item.extracted_name or "").strip()
    rx_ings = sorted(
        normalize_ingredient_name(p)
        for p in rx_name_raw.split("+")
        if p.strip()
    )
    med_ings = sorted(normalize_ingredient_name(ing.normalized_name or ing.ingredient_name) for ing in med.ingredients)
    med_generic = normalize_ingredient_name(med.generic_name)
    rx_brand = (rx_item.brand_name or "").strip().lower()
    inv_brand_low = brand.brand_name.strip().lower()

    same_ingredient = False
    if rx_ings and (rx_ings == med_ings or (len(rx_ings) == 1 and rx_ings[0] == med_generic)):
        same_ingredient = True
    elif rx_brand and rx_brand == inv_brand_low:
        same_ingredient = True
    elif len(rx_ings) == 1 and rx_ings[0] == inv_brand_low:
        same_ingredient = True

    if not same_ingredient:
        return False, False

    # Strength MUST match when specified (never equate 500 mg with 650 mg)
    if rx_item.strength:
        rx_tokens = sorted(parse_strength_tokens(rx_item.strength))
        med_tokens = sorted(
            (round(float(ing.strength_value), 4), ing.strength_unit.lower())
            for ing in med.ingredients
        )
        if rx_tokens and med_tokens:
            if rx_tokens != med_tokens:
                return False, True
        else:
            rx_s = rx_item.strength.strip().lower().replace(" ", "")
            med_s = (med.strength_summary or "").strip().lower().replace(" ", "")
            if rx_s and med_s and rx_s != med_s:
                return False, True

    # Dosage form MUST match when specified (never equate Tablet with Syrup)
    if rx_item.dosage_form:
        if normalize_dosage_form(rx_item.dosage_form) != normalize_dosage_form(med.dosage_form):
            return False, True

    # Release mechanism MUST match when explicitly specified
    if rx_item.release_mechanism:
        if normalize_release_mechanism(rx_item.release_mechanism) != normalize_release_mechanism(med.release_mechanism):
            return False, True

    # If patient specified an exact brand name and this inventory row is a different brand of the exact formulation,
    # treat exact formulation bioequivalent as exact match only if brand wasn't strictly forced, or mark exact.
    return True, False


def find_prescription_pharmacy_availability(
    db: Session,
    *,
    rx_items: List[PrescriptionItem],
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    radius_km: float = 25.0,
    filter_mode: str = "nearest",  # nearest | all_available | partial | all
) -> List[dict]:
    """Compare confirmed prescription medicines against actual nearby pharmacy inventories."""
    confirmed_items = [it for it in rx_items if (it.extracted_name or "").strip()]
    if not confirmed_items:
        return []

    nearby = find_nearby_verified_pharmacies(
        db,
        latitude=latitude,
        longitude=longitude,
        radius_km=radius_km,
    )
    if not nearby:
        return []

    ph_ids = [ph.id for ph, _ in nearby]
    inv_rows = (
        db.query(InventoryItem)
        .options(
            joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine).joinedload(MedicineCatalogue.ingredients),
            joinedload(InventoryItem.brand).joinedload(MedicineBrand.manufacturer),
        )
        .filter(
            InventoryItem.pharmacy_id.in_(ph_ids),
            InventoryItem.deleted_at.is_(None),
        )
        .all()
    )
    inv_by_pharmacy: dict[str, List[InventoryItem]] = {pid: [] for pid in ph_ids}
    for inv in inv_rows:
        inv_by_pharmacy.setdefault(inv.pharmacy_id, []).append(inv)

    pharmacy_cards: List[dict] = []
    for ph, dist in nearby:
        ph_inv = inv_by_pharmacy.get(ph.id, [])
        med_results: List[dict] = []
        available_count = 0

        for rx_it in confirmed_items:
            exact_in_stock: List[InventoryItem] = []
            exact_out_of_stock: List[InventoryItem] = []
            alternatives: List[InventoryItem] = []

            for inv in ph_inv:
                is_exact, is_alt = _inv_matches_rx_item(inv, rx_it)
                in_stock = not inv.is_marked_unavailable and inv.available_quantity > 0
                if is_exact:
                    if in_stock:
                        exact_in_stock.append(inv)
                    else:
                        exact_out_of_stock.append(inv)
                elif is_alt and in_stock:
                    alternatives.append(inv)

            # Prefer matching requested brand first among exact matches, else lowest price
            req_brand = (rx_it.brand_name or "").strip().lower()
            exact_in_stock.sort(
                key=lambda x: (0 if req_brand and req_brand == x.brand.brand_name.strip().lower() else 1, float(x.selling_price))
            )

            if exact_in_stock:
                best = exact_in_stock[0]
                available_count += 1
                med_results.append({
                    "prescription_item_id": rx_it.id,
                    "medicine_name": rx_it.extracted_name,
                    "requested_brand": rx_it.brand_name,
                    "strength": rx_it.strength,
                    "dosage_form": rx_it.dosage_form,
                    "requested_quantity": rx_it.quantity,
                    "status": "AVAILABLE",
                    "stock_status": best.stock_status.value,
                    "brand_name": best.brand.brand_name,
                    "available_quantity": best.available_quantity,
                    "price": float(best.selling_price),
                    "stock_freshness": compute_effective_freshness(best).value,
                    "last_confirmed_at": best.last_confirmed_at.isoformat(),
                    "alternatives": [],
                })
            else:
                out_row = exact_out_of_stock[0] if exact_out_of_stock else None
                alt_list = [
                    {
                        "brand_name": alt.brand.brand_name,
                        "medicine_name": alt.brand.medicine.display_name,
                        "strength": alt.brand.medicine.strength_summary,
                        "dosage_form": alt.brand.medicine.dosage_form,
                        "available_quantity": alt.available_quantity,
                        "price": float(alt.selling_price),
                        "note": "Different strength or dosage form — requires pharmacist verification.",
                    }
                    for alt in alternatives[:3]
                ]
                med_results.append({
                    "prescription_item_id": rx_it.id,
                    "medicine_name": rx_it.extracted_name,
                    "requested_brand": rx_it.brand_name,
                    "strength": rx_it.strength,
                    "dosage_form": rx_it.dosage_form,
                    "requested_quantity": rx_it.quantity,
                    "status": "OUT_OF_STOCK",
                    "stock_status": out_row.stock_status.value if out_row else "OUT_OF_STOCK",
                    "brand_name": out_row.brand.brand_name if out_row else None,
                    "available_quantity": 0,
                    "price": float(out_row.selling_price) if out_row else None,
                    "stock_freshness": compute_effective_freshness(out_row).value if out_row else None,
                    "last_confirmed_at": out_row.last_confirmed_at.isoformat() if out_row else None,
                    "alternatives": alt_list,
                })

        total_req = len(confirmed_items)
        if available_count == total_req:
            tier = "ALL_AVAILABLE"
        elif available_count > 0:
            tier = "PARTIAL"
        else:
            tier = "NONE_AVAILABLE"

        if filter_mode == "all_available" and tier != "ALL_AVAILABLE":
            continue
        if filter_mode == "partial" and tier != "PARTIAL":
            continue
        if filter_mode in ("nearest", "all") and available_count == 0:
            # Show pharmacies only if they stock at least one requested medicine
            continue

        pharmacy_cards.append({
            "pharmacy_id": ph.id,
            "pharmacy_name": ph.name,
            "distance_km": dist,
            "address": f"{ph.location.address_line_1}, {ph.location.city}, {ph.location.state} {ph.location.postal_code}",
            "city": ph.location.city,
            "latitude": ph.location.latitude,
            "longitude": ph.location.longitude,
            "contact_number": ph.contact_number,
            "stock_freshness": ph.stock_freshness_mode.value,
            "available_count": available_count,
            "total_requested": total_req,
            "availability_tier": tier,
            "medicines": med_results,
        })

    # Always sort nearest first by default, breaking ties by highest availability count
    pharmacy_cards.sort(
        key=lambda c: (c["distance_km"] if c["distance_km"] is not None else float("inf"), -c["available_count"], c["pharmacy_name"])
    )
    return pharmacy_cards
