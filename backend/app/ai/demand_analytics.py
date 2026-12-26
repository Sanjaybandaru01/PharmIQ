"""8. Inventory & Price Analytics Service (using real DB records only)."""

from sqlalchemy.orm import Session, joinedload

from app.models.enums import StockStatus
from app.models.medicine import InventoryItem, MedicineBrand


def get_pharmacy_inventory_analytics(db: Session, pharmacy_id: str) -> dict:
    """Compute basic inventory and pricing analytics strictly from actual pharmacy database rows."""
    inv_items = (
        db.query(InventoryItem)
        .options(joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine))
        .filter(InventoryItem.pharmacy_id == pharmacy_id, InventoryItem.deleted_at.is_(None))
        .all()
    )

    total_skus = len(inv_items)
    total_units = sum(i.available_quantity for i in inv_items)
    in_stock = sum(1 for i in inv_items if i.stock_status == StockStatus.IN_STOCK)
    low_stock = sum(1 for i in inv_items if i.stock_status == StockStatus.LOW_STOCK)
    out_of_stock = sum(
        1 for i in inv_items if i.stock_status in (StockStatus.OUT_OF_STOCK, StockStatus.UNAVAILABLE)
    )

    price_insights = []
    for inv in inv_items:
        mrp = float(inv.brand.mrp_reference_price)
        selling = float(inv.selling_price)
        diff_pct = round(((mrp - selling) / mrp) * 100, 1) if mrp > 0 else 0.0
        price_insights.append({
            "brand_name": inv.brand.brand_name,
            "medicine_name": inv.brand.medicine.display_name,
            "available_quantity": inv.available_quantity,
            "selling_price": selling,
            "mrp_reference_price": mrp,
            "discount_vs_mrp_pct": diff_pct,
            "stock_status": inv.stock_status.value,
        })

    return {
        "inventory_summary": {
            "total_skus": total_skus,
            "total_units": total_units,
            "in_stock_count": in_stock,
            "low_stock_count": low_stock,
            "out_of_stock_count": out_of_stock,
        },
        "price_comparison_insights": price_insights,
    }
