"""Inventory status helpers and validated bulk CSV inventory import service."""

import csv
from datetime import date, datetime, timezone
import io
import logging
import re
from typing import Any, Optional

from fastapi import HTTPException, status
from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.ai.normalisation_service import (
    build_formulation_signature,
    normalize_dosage_form,
    normalize_ingredient_name,
    normalize_release_mechanism,
    parse_strength_tokens,
)
from app.models.enums import (
    CatalogueVerificationStatus,
    InventoryTxnType,
    StockFreshness,
    StockStatus,
)
from app.models.medicine import (
    InventoryBatch,
    InventoryItem,
    InventoryTransaction,
    Manufacturer,
    MedicineBrand,
    MedicineCatalogue,
    MedicineIngredient,
)
from app.models.pharmacy import PharmacyProfile
from app.models.user import User

logger = logging.getLogger("pharmiq.inventory.import")


def refresh_stock_status(item: InventoryItem) -> None:
    """Update derived StockStatus from available_quantity and threshold."""
    threshold = item.low_stock_threshold if item.low_stock_threshold is not None else 10
    if item.is_marked_unavailable:
        item.stock_status = StockStatus.UNAVAILABLE
    elif item.available_quantity <= 0:
        item.stock_status = StockStatus.OUT_OF_STOCK
    elif item.available_quantity <= threshold:
        item.stock_status = StockStatus.LOW_STOCK
    else:
        item.stock_status = StockStatus.IN_STOCK


class CsvInventoryRow(BaseModel):
    """Pydantic schema validating each normalized CSV inventory row."""

    brand_name: str = Field(min_length=1, max_length=200)
    medicine_name: Optional[str] = Field(default=None, max_length=220)
    active_ingredient: Optional[str] = Field(default=None, max_length=220)
    strength: Optional[str] = Field(default=None, max_length=120)
    dosage_form: Optional[str] = Field(default=None, max_length=80)
    manufacturer_name: Optional[str] = Field(default=None, max_length=200)
    quantity: int = Field(ge=0)
    price: float = Field(ge=0.0)
    batch_number: Optional[str] = Field(default=None, max_length=80)
    expiry_date: Optional[date] = None
    stock_status: Optional[str] = None

    @field_validator("expiry_date", mode="before")
    @classmethod
    def parse_expiry_date(cls, v: Any) -> Optional[date]:
        if v is None:
            return None
        s = str(v).strip()
        if not s:
            return None
        for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%Y/%m/%d", "%d/%m/%Y"):
            try:
                return datetime.strptime(s, fmt).date()
            except ValueError:
                continue
        raise ValueError(f"Invalid expiry_date format '{s}'. Expected YYYY-MM-DD.")


def _normalize_row(raw_row: dict[Any, Any]) -> dict[str, Any]:
    """Normalize CSV column headers and map supported column aliases."""
    norm: dict[str, str] = {}
    for k, v in raw_row.items():
        if k is None:
            continue
        key = str(k).strip().lstrip("\ufeff").lower().replace(" ", "_")
        norm[key] = str(v).strip() if v is not None else ""

    def _pick(*aliases: str) -> str:
        for a in aliases:
            val = norm.get(a, "")
            if val != "":
                return val
        return ""

    return {
        "brand_name": _pick("brand_name", "brand", "product_brand"),
        "medicine_name": _pick("medicine_name", "generic_name", "display_name") or None,
        "active_ingredient": _pick("active_ingredient", "composition", "ingredient") or None,
        "strength": _pick("strength", "strength_summary") or None,
        "dosage_form": _pick("dosage_form", "form") or None,
        "manufacturer_name": _pick("manufacturer_name", "manufacturer") or None,
        "quantity": _pick("quantity", "qty", "available_quantity", "stock"),
        "price": _pick("unit_price_inr", "price", "selling_price", "unit_price"),
        "batch_number": _pick("batch_number", "batch", "batch_no") or None,
        "expiry_date": _pick("expiry_date", "expiry", "exp_date") or None,
        "stock_status": (_pick("stock_status") or "").upper() or None,
    }


def _build_csv_formulation_signature(
    active_ingredient: str,
    strength: str,
    dosage_form: str,
) -> tuple[str, list[tuple[str, float, str]]]:
    """Build deterministic formulation signature even for devices, percentages, or combos."""
    raw_ings = [p.strip() for p in re.split(r"[+,]", active_ingredient) if p.strip()]
    if not raw_ings:
        raw_ings = [active_ingredient.strip() or "Unspecified"]

    tokens = parse_strength_tokens(strength)
    pairs: list[tuple[str, float, str]] = []
    seen_norm: set[tuple[str, float, str]] = set()

    if tokens and len(tokens) == len(raw_ings):
        for ing, (val, unit) in zip(raw_ings, tokens):
            key = (normalize_ingredient_name(ing), val, unit)
            if key not in seen_norm:
                seen_norm.add(key)
                pairs.append((ing, val, unit))
    elif tokens and len(raw_ings) == 1:
        val, unit = tokens[0]
        pairs.append((raw_ings[0], val, unit))
    else:
        compact_strength = re.sub(r"\s+", "", strength.strip().lower()) or "standard"
        for idx, ing in enumerate(raw_ings):
            unit_label = compact_strength[:24] if idx == 0 else "component"
            key = (normalize_ingredient_name(ing), 1.0, unit_label)
            if key not in seen_norm:
                seen_norm.add(key)
                pairs.append((ing, 1.0, unit_label))

    # Include normalized raw strength when token parsing collapsed formats like '100 mg/5 mL' or '5% w/v'
    sig = build_formulation_signature(pairs, dosage_form, "Oral", "Immediate Release")
    if not tokens or "/" in strength or "%" in strength:
        clean_raw_strength = re.sub(r"\s+", "", strength.strip().lower())
        sig = f"{sig}|{clean_raw_strength}"
    return sig, pairs


def _resolve_or_create_brand(
    db: Session,
    validated: CsvInventoryRow,
    existing_brands: dict[str, MedicineBrand],
) -> tuple[Optional[MedicineBrand], Optional[str]]:
    """Find matching verified/existing brand or create catalogue + brand from full CSV metadata."""
    key = validated.brand_name.strip().lower()
    matched = existing_brands.get(key)
    if matched:
        # If CSV explicitly gives a different strength (e.g. Calpol 500 vs Calpol 650), avoid mismatch
        if validated.strength:
            cat_strength = (matched.medicine.strength_summary or "").strip().lower()
            csv_strength = validated.strength.strip().lower()
            if cat_strength == csv_strength or csv_strength in cat_strength or cat_strength in csv_strength:
                return matched, None
        else:
            return matched, None

    med_name = (validated.medicine_name or "").strip()
    ing_text = (validated.active_ingredient or med_name).strip()
    strength_text = (validated.strength or "Standard").strip()
    form_text = (validated.dosage_form or "Unit").strip()

    if not med_name and not validated.active_ingredient:
        return (
            None,
            f"brand '{validated.brand_name}' not found in catalogue and medicine_name/active_ingredient missing",
        )

    display_med_name = med_name or validated.brand_name
    sig, ingredient_pairs = _build_csv_formulation_signature(ing_text, strength_text, form_text)

    med = db.query(MedicineCatalogue).filter(MedicineCatalogue.formulation_signature == sig).first()
    if not med:
        med = MedicineCatalogue(
            generic_name=display_med_name,
            display_name=f"{display_med_name} {strength_text} {form_text}".strip(),
            dosage_form=form_text.title() if normalize_dosage_form(form_text) == "tablet" else form_text,
            route="Oral",
            release_mechanism=normalize_release_mechanism("Immediate Release").title(),
            strength_summary=strength_text,
            is_combination=len(ingredient_pairs) > 1,
            schedule_category="OTC",
            requires_prescription=False,
            gst_rate_pct=12.0,
            therapeutic_category="General",
            formulation_signature=sig,
            verification_status=CatalogueVerificationStatus.PENDING_REVIEW,
        )
        db.add(med)
        db.flush()
        for ing_name, val, unit in ingredient_pairs:
            db.add(
                MedicineIngredient(
                    medicine_id=med.id,
                    ingredient_name=ing_name,
                    normalized_name=normalize_ingredient_name(ing_name),
                    strength_value=val,
                    strength_unit=unit[:24],
                )
            )
        db.flush()

    mfr_name = (validated.manufacturer_name or "Pharmacy Catalogue Import").strip()
    mfr = db.query(Manufacturer).filter(func.lower(Manufacturer.name) == mfr_name.lower()).first()
    if not mfr:
        mfr = Manufacturer(name=mfr_name, country="India")
        db.add(mfr)
        db.flush()

    pack_size = "1 unit"
    brand = (
        db.query(MedicineBrand)
        .filter(
            MedicineBrand.medicine_id == med.id,
            func.lower(MedicineBrand.brand_name) == key,
            MedicineBrand.pack_size == pack_size,
        )
        .first()
    )
    if not brand:
        brand = MedicineBrand(
            medicine_id=med.id,
            manufacturer_id=mfr.id,
            brand_name=validated.brand_name.strip(),
            pack_size=pack_size,
            mrp_reference_price=validated.price,
            is_bioequivalent_verified=False,
        )
        db.add(brand)
        db.flush()

    existing_brands[key] = brand
    return brand, None


def import_inventory_csv(
    *,
    raw_bytes: bytes,
    filename: str,
    pharmacy: PharmacyProfile,
    actor: User,
    db: Session,
) -> dict[str, Any]:
    """Parse, validate, insert/update CSV inventory items for a pharmacy with full diagnostics."""
    try:
        content = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = raw_bytes.decode("latin-1", errors="ignore")

    reader = csv.DictReader(io.StringIO(content))
    if not reader.fieldnames:
        logger.warning(
            "CSV_IMPORT_REJECTED pharmacy_id=%s filename=%s reason=missing_headers",
            pharmacy.id,
            filename,
        )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "CSV_INVALID_FORMAT",
                "message": "CSV file is empty or missing column headers.",
                "diagnostics": {
                    "parsed_rows": 0,
                    "valid_rows": 0,
                    "inserted_count": 0,
                    "updated_count": 0,
                    "rejected_count": 0,
                    "rejected_rows": [],
                    "commit_status": "NOT_ATTEMPTED",
                },
            },
        )

    now = datetime.now(timezone.utc)
    parsed_rows = 0
    valid_rows = 0
    inserted_count = 0
    updated_count = 0
    rejected_rows: list[dict[str, Any]] = []
    errors: list[str] = []

    all_brands = db.query(MedicineBrand).filter(MedicineBrand.deleted_at.is_(None)).all()
    brand_lookup: dict[str, MedicineBrand] = {b.brand_name.strip().lower(): b for b in all_brands}

    for idx, raw_row in enumerate(reader, start=2):
        # Skip completely blank trailing lines
        if not any(str(v or "").strip() for v in raw_row.values()):
            continue
        parsed_rows += 1
        mapped = _normalize_row(raw_row)

        try:
            validated = CsvInventoryRow.model_validate(mapped)
        except ValidationError as exc:
            err_msg = "; ".join(f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}" for e in exc.errors())
            reason = f"Validation failed ({err_msg})"
            rejected_rows.append({"row": idx, "brand": mapped.get("brand_name") or "", "reason": reason})
            errors.append(f"Row {idx}: {reason}")
            continue

        valid_rows += 1
        brand, brand_err = _resolve_or_create_brand(db, validated, brand_lookup)
        if not brand:
            reason = brand_err or f"Unable to resolve brand '{validated.brand_name}'"
            rejected_rows.append({"row": idx, "brand": validated.brand_name, "reason": reason})
            errors.append(f"Row {idx}: {reason}")
            continue

        inv = (
            db.query(InventoryItem)
            .filter(InventoryItem.pharmacy_id == pharmacy.id, InventoryItem.brand_id == brand.id)
            .first()
        )
        mark_unavail = validated.stock_status == "UNAVAILABLE"

        if inv and inv.deleted_at is None:
            prev_qty = inv.available_quantity
            delta = validated.quantity - prev_qty
            inv.available_quantity = validated.quantity
            inv.selling_price = validated.price
            inv.is_marked_unavailable = mark_unavail
            inv.last_confirmed_at = now
            refresh_stock_status(inv)
            db.add(
                InventoryTransaction(
                    inventory_item_id=inv.id,
                    medicine_id=brand.medicine_id,
                    pharmacy_id=pharmacy.id,
                    actor_user_id=actor.id,
                    txn_type=InventoryTxnType.ADJUSTMENT,
                    quantity_delta=delta,
                    previous_stock=prev_qty,
                    balance_after=validated.quantity,
                    notes=f"CSV bulk update ({filename})",
                )
            )
            updated_count += 1
        else:
            if inv and inv.deleted_at is not None:
                inv.deleted_at = None
                inv.available_quantity = validated.quantity
                inv.selling_price = validated.price
                inv.is_marked_unavailable = mark_unavail
                inv.last_confirmed_at = now
            else:
                inv = InventoryItem(
                    pharmacy_id=pharmacy.id,
                    brand_id=brand.id,
                    available_quantity=validated.quantity,
                    low_stock_threshold=10,
                    selling_price=validated.price,
                    is_marked_unavailable=mark_unavail,
                    last_confirmed_at=now,
                )
                db.add(inv)
            refresh_stock_status(inv)
            db.flush()
            db.add(
                InventoryTransaction(
                    inventory_item_id=inv.id,
                    medicine_id=brand.medicine_id,
                    pharmacy_id=pharmacy.id,
                    actor_user_id=actor.id,
                    txn_type=InventoryTxnType.STOCK_IN,
                    quantity_delta=validated.quantity,
                    previous_stock=0,
                    balance_after=validated.quantity,
                    notes=f"CSV bulk import ({filename})",
                )
            )
            inserted_count += 1

        if validated.batch_number and validated.expiry_date:
            batch_no = validated.batch_number.strip()
            existing_batch = (
                db.query(InventoryBatch)
                .filter(
                    InventoryBatch.inventory_item_id == inv.id,
                    InventoryBatch.batch_number == batch_no,
                )
                .first()
            )
            if existing_batch:
                existing_batch.expiry_date = validated.expiry_date
                existing_batch.quantity = validated.quantity
            else:
                db.add(
                    InventoryBatch(
                        inventory_item_id=inv.id,
                        batch_number=batch_no,
                        expiry_date=validated.expiry_date,
                        quantity=validated.quantity,
                    )
                )

    total_imported = inserted_count + updated_count
    if total_imported == 0:
        db.rollback()
        logger.error(
            "CSV_IMPORT_ZERO_RECORDS pharmacy_id=%s owner_id=%s parsed_rows=%d valid_rows=%d inserted=%d updated=%d rejected=%d reasons=%s commit_status=ROLLED_BACK",
            pharmacy.id,
            actor.id,
            parsed_rows,
            valid_rows,
            inserted_count,
            updated_count,
            len(rejected_rows),
            rejected_rows,
        )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "CSV_IMPORT_NO_RECORDS",
                "message": f"CSV import failed: 0 of {parsed_rows} row(s) were imported.",
                "diagnostics": {
                    "parsed_rows": parsed_rows,
                    "valid_rows": valid_rows,
                    "inserted_count": inserted_count,
                    "updated_count": updated_count,
                    "rejected_count": len(rejected_rows),
                    "rejected_rows": rejected_rows[:25],
                    "commit_status": "ROLLED_BACK",
                },
            },
        )

    pharmacy.last_inventory_sync_at = now
    try:
        db.commit()
        commit_status = "COMMITTED"
    except Exception as exc:
        db.rollback()
        logger.exception(
            "CSV_IMPORT_COMMIT_FAILED pharmacy_id=%s owner_id=%s parsed_rows=%d error=%s",
            pharmacy.id,
            actor.id,
            parsed_rows,
            exc,
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "code": "CSV_IMPORT_DB_COMMIT_FAILED",
                "message": "Database commit failed while saving CSV inventory records.",
                "diagnostics": {
                    "parsed_rows": parsed_rows,
                    "valid_rows": valid_rows,
                    "inserted_count": 0,
                    "updated_count": 0,
                    "rejected_count": len(rejected_rows),
                    "rejected_rows": rejected_rows[:25],
                    "commit_status": f"ROLLED_BACK: {exc}",
                },
            },
        )

    logger.info(
        "CSV_IMPORT_COMPLETE pharmacy_id=%s owner_id=%s filename=%s parsed_rows=%d valid_rows=%d inserted=%d updated=%d rejected=%d commit_status=%s rejected_reasons=%s",
        pharmacy.id,
        actor.id,
        filename,
        parsed_rows,
        valid_rows,
        inserted_count,
        updated_count,
        len(rejected_rows),
        commit_status,
        rejected_rows,
    )

    return {
        "imported_or_updated": total_imported,
        "parsed_rows": parsed_rows,
        "valid_rows": valid_rows,
        "inserted_count": inserted_count,
        "updated_count": updated_count,
        "rejected_count": len(rejected_rows),
        "rejected_rows": rejected_rows,
        "errors": errors,
        "commit_status": commit_status,
    }
