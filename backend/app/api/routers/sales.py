"""Pharmacy Billing, Sales History, and Real-Time Sales Analytics endpoints."""

from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session, joinedload

from app.core.deps import get_owner_pharmacy, require_roles
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.pharmacy import PharmacyProfile
from app.models.sales import Sale
from app.models.user import User
from app.schemas.sales import SaleCreateRequest
from app.services.billing import generate_bill_for_pharmacy, serialize_sale
from app.services.sales_analytics import (
    get_brand_rankings,
    get_daily_analytics,
    get_daily_sales,
    get_medicine_sales_breakdown,
    get_monthly_analytics,
    get_monthly_sales,
    get_sales_overview,
    get_stock_and_ai_insights,
    get_weekly_analytics,
    get_weekly_sales,
)

router = APIRouter(prefix="/pharmacy", tags=["Pharmacy Billing & Analytics"])


@router.post("/sales", status_code=status.HTTP_201_CREATED)
def create_sale_bill(
    payload: SaleCreateRequest,
    current_user: User = Depends(require_roles(UserRole.PHARMACY_OWNER)),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    """Generate a customer bill, atomically deduct inventory, and record SALE stock movements."""
    sale = generate_bill_for_pharmacy(db, pharmacy=pharmacy, actor=current_user, payload=payload)
    return {
        "message": "Bill generated successfully.",
        "sale": serialize_sale(sale, pharmacy),
    }


@router.get("/sales")
def list_sales_history(
    q: Optional[str] = Query(default=None, description="Search by bill number, customer name, or contact"),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    """List completed bills strictly belonging to the owner's pharmacy."""
    query = (
        db.query(Sale)
        .options(joinedload(Sale.items))
        .filter(Sale.pharmacy_id == pharmacy.id, Sale.status == "COMPLETED")
        .order_by(Sale.created_at.desc())
    )
    if start_date:
        query = query.filter(Sale.created_at >= datetime.combine(start_date, datetime.min.time(), tzinfo=timezone.utc))
    if end_date:
        query = query.filter(Sale.created_at <= datetime.combine(end_date, datetime.max.time(), tzinfo=timezone.utc))

    rows = query.all()
    if q and q.strip():
        ql = q.strip().lower()
        rows = [
            s
            for s in rows
            if ql in s.bill_number.lower()
            or ql in s.customer_name.lower()
            or (s.customer_contact and ql in s.customer_contact.lower())
        ]

    total = len(rows)
    start = (page - 1) * page_size
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [serialize_sale(s, pharmacy) for s in rows[start : start + page_size]],
    }


@router.get("/sales/{sale_id}")
def get_sale_detail(
    sale_id: str,
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    sale = (
        db.query(Sale)
        .options(joinedload(Sale.items))
        .filter(Sale.id == sale_id, Sale.pharmacy_id == pharmacy.id)
        .first()
    )
    if not sale:
        raise HTTPException(status_code=404, detail={"code": "SALE_NOT_FOUND", "message": "Bill not found."})
    return serialize_sale(sale, pharmacy)


@router.get("/sales/{sale_id}/bill")
def get_printable_bill(
    sale_id: str,
    format: str = Query(default="json", pattern="^(json|html)$"),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    """Return structured or printable HTML bill receipt for an owned sale."""
    sale = (
        db.query(Sale)
        .options(joinedload(Sale.items))
        .filter(Sale.id == sale_id, Sale.pharmacy_id == pharmacy.id)
        .first()
    )
    if not sale:
        raise HTTPException(status_code=404, detail={"code": "SALE_NOT_FOUND", "message": "Bill not found."})

    data = serialize_sale(sale, pharmacy)
    if format == "html":
        rows_html = "".join(
            f"<tr><td>{it['brand_name']} ({it['strength']})</td><td>{it['quantity']}</td>"
            f"<td>₹{it['unit_price']:.2f}</td><td>₹{it['line_total']:.2f}</td></tr>"
            for it in data["items"]
        )
        html = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Bill {data['bill_number']}</title>
<style>body{{font-family:Inter,Arial,sans-serif;padding:24px;color:#172B2B}}table{{width:100%;border-collapse:collapse;margin:16px 0}}th,td{{border-bottom:1px solid #ddd;padding:8px;text-align:left}}.tot{{font-weight:700;font-size:18px;color:#123D46}}</style>
</head><body>
<h2>{pharmacy.name}</h2>
<p>Bill No: <strong>{data['bill_number']}</strong> | Date: {data['created_at']}</p>
<p>Customer: {data['customer_name']} | Contact: {data['customer_contact'] or 'N/A'}</p>
<table><thead><tr><th>Medicine</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>{rows_html}</tbody></table>
<p>Subtotal: ₹{data['subtotal']:.2f}</p>
<p>Discount: ₹{data['discount_amount']:.2f}</p>
<p>Tax: ₹{data['tax_amount']:.2f}</p>
<p class="tot">Final Payable Amount: ₹{data['final_amount']:.2f}</p>
</body></html>"""
        return HTMLResponse(content=html)
    return data


@router.get("/analytics/overview")
def analytics_overview(
    period: str = Query(default="month", pattern="^(today|week|month|custom)$"),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    return get_sales_overview(db, pharmacy.id, period, start_date, end_date)


@router.get("/analytics/daily")
def analytics_daily(
    period: str = Query(default="month", pattern="^(today|week|month|custom)$"),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    return get_daily_sales(db, pharmacy.id, period, start_date, end_date)


@router.get("/analytics/weekly")
def analytics_weekly(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    return get_weekly_sales(db, pharmacy.id, start_date, end_date)


@router.get("/analytics/monthly")
def analytics_monthly(
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    return get_monthly_sales(db, pharmacy.id)


@router.get("/analytics/top-brands")
def analytics_top_brands(
    period: str = Query(default="month", pattern="^(today|week|month|custom)$"),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    data = get_brand_rankings(db, pharmacy.id, period, start_date, end_date)
    return {"total_units_sold": data["total_units_sold"], "items": data["top_brands"]}


@router.get("/analytics/least-brands")
def analytics_least_brands(
    period: str = Query(default="month", pattern="^(today|week|month|custom)$"),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    data = get_brand_rankings(db, pharmacy.id, period, start_date, end_date)
    return {"items": data["least_brands"]}


@router.get("/analytics/medicine-sales")
def analytics_medicine_sales(
    period: str = Query(default="month", pattern="^(today|week|month|custom)$"),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    return get_medicine_sales_breakdown(db, pharmacy.id, period, start_date, end_date)


@router.get("/analytics/stock-insights")
def analytics_stock_insights(
    period: str = Query(default="month", pattern="^(today|week|month|custom)$"),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    return get_stock_and_ai_insights(db, pharmacy.id, period, start_date, end_date)


@router.get("/analytics/daily-report")
def analytics_daily_report(
    target_date: Optional[date] = Query(default=None, alias="date"),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    """Strictly isolated Daily Analytics for a selected date (defaults to today in pharmacy timezone)."""
    return get_daily_analytics(db, pharmacy, target_date)


@router.get("/analytics/weekly-report")
def analytics_weekly_report(
    target_date: Optional[date] = Query(default=None, alias="date"),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    """Strictly isolated Weekly Analytics for the complete week containing target_date."""
    return get_weekly_analytics(db, pharmacy, target_date)


@router.get("/analytics/monthly-report")
def analytics_monthly_report(
    year: Optional[int] = Query(default=None, ge=2000, le=2100),
    month: Optional[int] = Query(default=None, ge=1, le=12),
    pharmacy: PharmacyProfile = Depends(get_owner_pharmacy),
    db: Session = Depends(get_db),
):
    """Strictly isolated Monthly Analytics for the selected month and year."""
    return get_monthly_analytics(db, pharmacy, year, month)
