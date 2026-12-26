"""Transactional pharmacy billing service with atomic stock deduction and idempotency."""

from collections import defaultdict
from datetime import datetime, timezone
import secrets

from fastapi import HTTPException, status
from sqlalchemy import update
from sqlalchemy.orm import Session, joinedload

from app.models.enums import InventoryTxnType, NotificationType, StockStatus
from app.models.medicine import InventoryItem, InventoryTransaction, MedicineBrand
from app.models.pharmacy import PharmacyProfile
from app.models.sales import Sale, SaleItem
from app.models.user import User
from app.schemas.sales import SaleCreateRequest
from app.services.audit import record_audit_log
from app.services.inventory import refresh_stock_status
from app.services.notifications import create_notification


def serialize_sale(sale: Sale, pharmacy: PharmacyProfile | None = None) -> dict:
    return {
        "id": sale.id,
        "bill_number": sale.bill_number,
        "pharmacy_id": sale.pharmacy_id,
        "pharmacy_name": pharmacy.name if pharmacy else None,
        "pharmacy_gstin": pharmacy.gstin if pharmacy else None,
        "customer_name": sale.customer_name,
        "customer_contact": sale.customer_contact,
        "item_count": len(sale.items),
        "total_quantity": sale.total_quantity,
        "subtotal": float(sale.subtotal),
        "discount_amount": float(sale.discount_amount),
        "tax_amount": float(sale.tax_amount),
        "final_amount": float(sale.final_amount),
        "status": sale.status,
        "created_by": sale.created_by,
        "created_at": sale.created_at.isoformat(),
        "items": [
            {
                "id": it.id,
                "inventory_item_id": it.inventory_item_id,
                "medicine_id": it.medicine_id,
                "brand_id": it.brand_id,
                "medicine_name": it.medicine_name_snapshot,
                "brand_name": it.brand_name_snapshot,
                "strength": it.strength_snapshot,
                "dosage_form": it.dosage_form_snapshot,
                "quantity": it.quantity,
                "unit_price": float(it.unit_price),
                "tax_rate_pct": float(it.tax_rate_pct),
                "tax_amount": float(it.tax_amount),
                "line_total": float(it.line_total),
            }
            for it in sale.items
        ],
    }


def generate_bill_for_pharmacy(
    db: Session,
    *,
    pharmacy: PharmacyProfile,
    actor: User,
    payload: SaleCreateRequest,
) -> Sale:
    """Atomically validate stock, compute server-side totals, create bill, and deduct inventory."""
    # 1. Idempotency check to prevent double deductions on retries / double-clicks
    if payload.idempotency_key:
        existing = (
            db.query(Sale)
            .options(joinedload(Sale.items))
            .filter(
                Sale.pharmacy_id == pharmacy.id,
                Sale.idempotency_key == payload.idempotency_key.strip(),
            )
            .first()
        )
        if existing:
            return existing

    # Combine quantities if the same inventory_item_id appears multiple times
    qty_by_inv: dict[str, int] = defaultdict(int)
    for item_in in payload.items:
        if item_in.quantity <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "INVALID_QUANTITY", "message": "Quantity must be greater than zero."},
            )
        qty_by_inv[item_in.inventory_item_id] += item_in.quantity

    customer_name = (payload.customer_name or "").strip() or "Walk-in Customer"
    customer_contact = (payload.customer_contact or "").strip() or None
    now = datetime.now(timezone.utc)
    bill_number = f"PIQ-{now.strftime('%Y%m%d')}-{secrets.token_hex(3).upper()}"

    sale = Sale(
        pharmacy_id=pharmacy.id,
        bill_number=bill_number,
        idempotency_key=payload.idempotency_key.strip() if payload.idempotency_key else None,
        customer_name=customer_name,
        customer_contact=customer_contact,
        total_quantity=0,
        subtotal=0.0,
        discount_amount=0.0,
        tax_amount=0.0,
        final_amount=0.0,
        created_by=actor.id,
    )

    try:
        db.add(sale)
        db.flush()

        subtotal = 0.0
        total_qty = 0
        line_entries: list[tuple[InventoryItem, int, float, float]] = []

        for inv_id, qty in qty_by_inv.items():
            # Fetch item metadata (owned by this pharmacy only)
            inv = (
                db.query(InventoryItem)
                .options(joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine))
                .filter(
                    InventoryItem.id == inv_id,
                    InventoryItem.pharmacy_id == pharmacy.id,
                    InventoryItem.deleted_at.is_(None),
                )
                .first()
            )
            if not inv:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail={"code": "INVENTORY_ITEM_NOT_FOUND", "message": "Selected medicine does not exist in your pharmacy inventory."},
                )
            if inv.is_marked_unavailable:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={
                        "code": "MEDICINE_UNAVAILABLE",
                        "message": f"{inv.brand.brand_name} is currently marked unavailable.",
                    },
                )

            previous_stock = inv.available_quantity
            if previous_stock < qty:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={
                        "code": "INSUFFICIENT_STOCK",
                        "message": f"Insufficient stock. Only {previous_stock} units are available.",
                    },
                )

            # Atomic conditional deduction prevents two simultaneous bills overselling remaining stock
            stmt = (
                update(InventoryItem)
                .where(
                    InventoryItem.id == inv.id,
                    InventoryItem.pharmacy_id == pharmacy.id,
                    InventoryItem.deleted_at.is_(None),
                    InventoryItem.is_marked_unavailable.is_(False),
                    InventoryItem.available_quantity >= qty,
                )
                .values(available_quantity=InventoryItem.available_quantity - qty)
            )
            res = db.execute(stmt)
            if res.rowcount != 1:
                db.refresh(inv)
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={
                        "code": "INSUFFICIENT_STOCK",
                        "message": f"Insufficient stock. Only {inv.available_quantity} units are available.",
                    },
                )

            db.refresh(inv)
            inv.last_confirmed_at = now
            refresh_stock_status(inv)

            unit_price = round(float(inv.selling_price), 2)
            line_total = round(unit_price * qty, 2)
            gst_pct = float(inv.brand.medicine.gst_rate_pct or 0.0)
            subtotal += line_total
            total_qty += qty
            line_entries.append((inv, qty, unit_price, gst_pct))

            db.add(
                InventoryTransaction(
                    inventory_item_id=inv.id,
                    medicine_id=inv.brand.medicine_id,
                    pharmacy_id=pharmacy.id,
                    actor_user_id=actor.id,
                    txn_type=InventoryTxnType.SALE,
                    quantity_delta=-qty,
                    previous_stock=previous_stock,
                    balance_after=inv.available_quantity,
                    reference_id=sale.id,
                    notes=f"Sold via Bill {bill_number}",
                )
            )

            if inv.stock_status in (StockStatus.LOW_STOCK, StockStatus.OUT_OF_STOCK):
                create_notification(
                    db,
                    user_id=actor.id,
                    notification_type=NotificationType.LOW_INVENTORY,
                    title=f"Stock alert: {inv.brand.brand_name}",
                    message=f"Remaining stock after Bill {bill_number}: {inv.available_quantity} units.",
                    metadata={"inventory_item_id": inv.id, "bill_number": bill_number},
                )

        subtotal = round(subtotal, 2)
        discount_pct = float(payload.discount_pct or 0.0)
        discount_amount = round(subtotal * (discount_pct / 100.0), 2)
        taxable_ratio = ((subtotal - discount_amount) / subtotal) if subtotal > 0 else 1.0

        total_tax = 0.0
        for inv, qty, unit_price, gst_pct in line_entries:
            line_sub = round(unit_price * qty, 2)
            line_tax = round((line_sub * taxable_ratio) * (gst_pct / 100.0), 2)
            total_tax += line_tax
            med = inv.brand.medicine
            db.add(
                SaleItem(
                    sale_id=sale.id,
                    inventory_item_id=inv.id,
                    medicine_id=med.id,
                    brand_id=inv.brand_id,
                    medicine_name_snapshot=med.display_name,
                    brand_name_snapshot=inv.brand.brand_name,
                    strength_snapshot=med.strength_summary,
                    dosage_form_snapshot=med.dosage_form,
                    quantity=qty,
                    unit_price=unit_price,
                    tax_rate_pct=gst_pct,
                    tax_amount=line_tax,
                    line_total=line_sub,
                )
            )

        total_tax = round(total_tax, 2)
        final_amount = round(max(0.0, subtotal - discount_amount + total_tax), 2)

        sale.total_quantity = total_qty
        sale.subtotal = subtotal
        sale.discount_amount = discount_amount
        sale.tax_amount = total_tax
        sale.final_amount = final_amount
        pharmacy.last_inventory_sync_at = now

        record_audit_log(
            db,
            action="SALE_BILL_GENERATED",
            resource_type="Sale",
            resource_id=sale.id,
            actor=actor,
            details={"bill_number": bill_number, "final_amount": final_amount, "total_quantity": total_qty},
        )
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise

    return (
        db.query(Sale)
        .options(joinedload(Sale.items))
        .filter(Sale.id == sale.id)
        .first()
    )
