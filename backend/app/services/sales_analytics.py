"""Real database-backed pharmacy sales, brand, medicine, and stock analytics.

Strictly uses completed bills (status == 'COMPLETED'), pharmacy's configured
timezone and week-start convention, and historical prices saved on SaleItem.
"""

from calendar import monthrange
from datetime import date, datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy.orm import Session, joinedload

from app.models.enums import StockStatus
from app.models.medicine import InventoryBatch, InventoryItem, InventoryTransaction, MedicineBrand
from app.models.pharmacy import PharmacyProfile
from app.models.sales import Sale, SaleItem


def _get_tz(tz_name: Optional[str]) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name or "Asia/Kolkata")
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _to_local_dt(dt: datetime, tz: ZoneInfo) -> datetime:
    return _ensure_utc(dt).astimezone(tz)


def _fetch_completed_sales_local(
    db: Session,
    pharmacy: PharmacyProfile,
    start_local_date: date,
    end_local_date: date,
) -> list[tuple[Sale, datetime]]:
    """Fetch COMPLETED sales whose created_at in pharmacy's timezone lies within [start_local_date, end_local_date]."""
    tz = _get_tz(pharmacy.timezone)
    start_local = datetime.combine(start_local_date, datetime.min.time(), tzinfo=tz)
    end_local = datetime.combine(end_local_date, datetime.max.time(), tzinfo=tz)

    # Pad query window in UTC by 1 day on each side for SQLite/Postgres safety, then exact-filter in pharmacy TZ
    utc_pad_start = (start_local.astimezone(timezone.utc) - timedelta(days=1)).replace(tzinfo=None)
    utc_pad_end = (end_local.astimezone(timezone.utc) + timedelta(days=1)).replace(tzinfo=None)

    candidates = (
        db.query(Sale)
        .options(joinedload(Sale.items))
        .filter(
            Sale.pharmacy_id == pharmacy.id,
            Sale.status == "COMPLETED",
            Sale.created_at >= utc_pad_start,
            Sale.created_at <= utc_pad_end,
        )
        .order_by(Sale.created_at.asc())
        .all()
    )

    matched: list[tuple[Sale, datetime]] = []
    for s in candidates:
        local_dt = _to_local_dt(s.created_at, tz)
        if start_local_date <= local_dt.date() <= end_local_date:
            matched.append((s, local_dt))
    return matched


def _compute_period_core(
    db: Session,
    pharmacy: PharmacyProfile,
    sales_with_local: list[tuple[Sale, datetime]],
) -> dict:
    """Compute summary, brand rankings, medicine performance, stock remaining, and transactions for a period."""
    sales = [s for s, _ in sales_with_local]

    total_amount = round(sum(float(s.final_amount) for s in sales), 2)
    total_bills = len(sales)
    total_units = sum(s.total_quantity for s in sales)
    distinct_meds = {it.medicine_id for s in sales for it in s.items}
    avg_bill = round(total_amount / total_bills, 2) if total_bills > 0 else 0.0

    # Current inventory for this pharmacy (verified brands & remaining stock)
    inv_rows = (
        db.query(InventoryItem)
        .options(joinedload(InventoryItem.brand).joinedload(MedicineBrand.manufacturer))
        .options(joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine))
        .filter(InventoryItem.pharmacy_id == pharmacy.id, InventoryItem.deleted_at.is_(None))
        .all()
    )

    tz = _get_tz(pharmacy.timezone)
    all_completed_items = (
        db.query(SaleItem, Sale.created_at)
        .join(SaleItem.sale)
        .filter(Sale.pharmacy_id == pharmacy.id, Sale.status == "COMPLETED")
        .all()
    )
    last_sale_by_brand: dict[str, date] = {}
    for sit, sdt in all_completed_items:
        ld = _to_local_dt(sdt, tz).date()
        if sit.brand_id not in last_sale_by_brand or ld > last_sale_by_brand[sit.brand_id]:
            last_sale_by_brand[sit.brand_id] = ld

    brand_stats: dict[str, dict] = {}
    med_stats: dict[str, dict] = {}

    for inv in inv_rows:
        b = inv.brand
        med = b.medicine
        brand_stats[b.id] = {
            "brand_id": b.id,
            "brand_name": b.brand_name,
            "manufacturer": b.manufacturer.name if b.manufacturer else None,
            "units_sold": 0,
            "sales_value": 0.0,
            "remaining_stock": inv.available_quantity,
            "last_sale_date": last_sale_by_brand[b.id].isoformat() if b.id in last_sale_by_brand else None,
        }
        m_entry = med_stats.setdefault(
            med.id,
            {
                "medicine_id": med.id,
                "medicine_name": med.display_name,
                "units_sold": 0,
                "revenue": 0.0,
                "remaining_stock": 0,
                "last_sale_date": None,
            },
        )
        m_entry["remaining_stock"] += inv.available_quantity

    for s, local_dt in sales_with_local:
        s_date_iso = local_dt.date().isoformat()
        for it in s.items:
            b_entry = brand_stats.setdefault(
                it.brand_id,
                {
                    "brand_id": it.brand_id,
                    "brand_name": it.brand_name_snapshot,
                    "manufacturer": None,
                    "units_sold": 0,
                    "sales_value": 0.0,
                    "remaining_stock": 0,
                    "last_sale_date": s_date_iso,
                },
            )
            b_entry["units_sold"] += it.quantity
            b_entry["sales_value"] = round(b_entry["sales_value"] + float(it.line_total), 2)

            m_entry = med_stats.setdefault(
                it.medicine_id,
                {
                    "medicine_id": it.medicine_id,
                    "medicine_name": it.medicine_name_snapshot,
                    "units_sold": 0,
                    "revenue": 0.0,
                    "remaining_stock": 0,
                    "last_sale_date": None,
                },
            )
            m_entry["units_sold"] += it.quantity
            m_entry["revenue"] = round(m_entry["revenue"] + float(it.line_total), 2)
            if m_entry["last_sale_date"] is None or s_date_iso > m_entry["last_sale_date"]:
                m_entry["last_sale_date"] = s_date_iso

    all_brands = list(brand_stats.values())
    for b in all_brands:
        b["unit_share_pct"] = round((b["units_sold"] / total_units) * 100, 1) if total_units > 0 else 0.0
        b["zero_sales_in_period"] = b["units_sold"] == 0

    top_brands = sorted(
        [b for b in all_brands if b["units_sold"] > 0],
        key=lambda x: (-x["units_sold"], -x["sales_value"]),
    )
    least_brands = sorted(
        all_brands,
        key=lambda x: (x["units_sold"], x["sales_value"], x["brand_name"]),
    )
    medicines_list = sorted(
        med_stats.values(),
        key=lambda x: (-x["units_sold"], -x["revenue"], x["medicine_name"]),
    )

    transactions = [
        {
            "id": s.id,
            "bill_number": s.bill_number,
            "customer_name": s.customer_name,
            "customer_contact": s.customer_contact,
            "item_count": len(s.items),
            "total_quantity": s.total_quantity,
            "subtotal": float(s.subtotal),
            "discount_amount": float(s.discount_amount),
            "tax_amount": float(s.tax_amount),
            "final_amount": float(s.final_amount),
            "local_date": local_dt.date().isoformat(),
            "local_time": local_dt.strftime("%H:%M"),
            "created_at": s.created_at.isoformat(),
        }
        for s, local_dt in reversed(sales_with_local)
    ]

    return {
        "summary": {
            "total_sales_amount": total_amount,
            "total_bills_generated": total_bills,
            "total_medicines_sold": len(distinct_meds),
            "total_units_sold": total_units,
            "average_bill_value": avg_bill,
        },
        "top_selling_brands": top_brands,
        "least_selling_brands": least_brands,
        "medicine_sales": medicines_list,
        "transactions": transactions,
        "has_sales": total_bills > 0,
        "empty_message": None if total_bills > 0 else "No sales recorded for this period",
    }


def get_daily_analytics(
    db: Session,
    pharmacy: PharmacyProfile,
    target_date: Optional[date] = None,
) -> dict:
    """Strictly isolated Daily Analytics for a single local calendar date."""
    tz = _get_tz(pharmacy.timezone)
    selected_date = target_date or datetime.now(tz).date()
    sales_with_local = _fetch_completed_sales_local(db, pharmacy, selected_date, selected_date)
    core = _compute_period_core(db, pharmacy, sales_with_local)

    # Hourly breakdown for the selected day
    hour_buckets: dict[int, dict] = {}
    for s, local_dt in sales_with_local:
        hr = local_dt.hour
        b = hour_buckets.setdefault(
            hr,
            {"hour": f"{hr:02d}:00", "sales_amount": 0.0, "bills_count": 0, "units_sold": 0},
        )
        b["sales_amount"] = round(b["sales_amount"] + float(s.final_amount), 2)
        b["bills_count"] += 1
        b["units_sold"] += s.total_quantity

    return {
        "period_type": "daily",
        "selected_date": selected_date.isoformat(),
        "prev_date": (selected_date - timedelta(days=1)).isoformat(),
        "next_date": (selected_date + timedelta(days=1)).isoformat(),
        "timezone": pharmacy.timezone,
        "hourly_breakdown": [hour_buckets[h] for h in sorted(hour_buckets.keys())],
        **core,
    }


def get_weekly_analytics(
    db: Session,
    pharmacy: PharmacyProfile,
    target_date: Optional[date] = None,
) -> dict:
    """Strictly isolated Weekly Analytics for the complete week containing target_date."""
    tz = _get_tz(pharmacy.timezone)
    anchor_date = target_date or datetime.now(tz).date()
    week_start_day = pharmacy.week_start_day % 7  # 0 = Monday default
    offset_days = (anchor_date.weekday() - week_start_day) % 7
    week_start = anchor_date - timedelta(days=offset_days)
    week_end = week_start + timedelta(days=6)

    sales_with_local = _fetch_completed_sales_local(db, pharmacy, week_start, week_end)
    core = _compute_period_core(db, pharmacy, sales_with_local)

    # Complete 7-day breakdown within the selected week
    day_map: dict[str, dict] = {}
    for d_idx in range(7):
        d = week_start + timedelta(days=d_idx)
        day_map[d.isoformat()] = {
            "date": d.isoformat(),
            "day_label": d.strftime("%a %d %b"),
            "sales_amount": 0.0,
            "bills_count": 0,
            "units_sold": 0,
        }

    for s, local_dt in sales_with_local:
        key = local_dt.date().isoformat()
        if key in day_map:
            day_map[key]["sales_amount"] = round(day_map[key]["sales_amount"] + float(s.final_amount), 2)
            day_map[key]["bills_count"] += 1
            day_map[key]["units_sold"] += s.total_quantity

    return {
        "period_type": "weekly",
        "selected_date": anchor_date.isoformat(),
        "week_start": week_start.isoformat(),
        "week_end": week_end.isoformat(),
        "week_label": f"{week_start.strftime('%d %b %Y')} – {week_end.strftime('%d %b %Y')}",
        "prev_week_date": (week_start - timedelta(days=7)).isoformat(),
        "next_week_date": (week_start + timedelta(days=7)).isoformat(),
        "timezone": pharmacy.timezone,
        "week_start_day": week_start_day,
        "daily_breakdown": list(day_map.values()),
        **core,
    }


def get_monthly_analytics(
    db: Session,
    pharmacy: PharmacyProfile,
    year: Optional[int] = None,
    month: Optional[int] = None,
) -> dict:
    """Strictly isolated Monthly Analytics for the entire selected month and year."""
    tz = _get_tz(pharmacy.timezone)
    today_local = datetime.now(tz).date()
    sel_year = year or today_local.year
    sel_month = month or today_local.month
    _, last_day = monthrange(sel_year, sel_month)

    month_start = date(sel_year, sel_month, 1)
    month_end = date(sel_year, sel_month, last_day)

    sales_with_local = _fetch_completed_sales_local(db, pharmacy, month_start, month_end)
    core = _compute_period_core(db, pharmacy, sales_with_local)

    # Day-wise breakdown for all days in the month (and week-wise summary within the month)
    day_map: dict[str, dict] = {}
    week_map: dict[str, dict] = {}

    for day_num in range(1, last_day + 1):
        d = date(sel_year, sel_month, day_num)
        day_map[d.isoformat()] = {
            "date": d.isoformat(),
            "day": day_num,
            "sales_amount": 0.0,
            "bills_count": 0,
            "units_sold": 0,
        }
        wk_num = ((day_num - 1) // 7) + 1
        wk_key = f"Week {wk_num}"
        week_map.setdefault(
            wk_key,
            {"week_label": wk_key, "sales_amount": 0.0, "bills_count": 0, "units_sold": 0},
        )

    for s, local_dt in sales_with_local:
        d = local_dt.date()
        key = d.isoformat()
        if key in day_map:
            day_map[key]["sales_amount"] = round(day_map[key]["sales_amount"] + float(s.final_amount), 2)
            day_map[key]["bills_count"] += 1
            day_map[key]["units_sold"] += s.total_quantity
        wk_num = ((d.day - 1) // 7) + 1
        wk_key = f"Week {wk_num}"
        if wk_key in week_map:
            week_map[wk_key]["sales_amount"] = round(week_map[wk_key]["sales_amount"] + float(s.final_amount), 2)
            week_map[wk_key]["bills_count"] += 1
            week_map[wk_key]["units_sold"] += s.total_quantity

    prev_month_end = month_start - timedelta(days=1)
    next_month_start = month_end + timedelta(days=1)

    return {
        "period_type": "monthly",
        "year": sel_year,
        "month": sel_month,
        "month_label": month_start.strftime("%B %Y"),
        "start_date": month_start.isoformat(),
        "end_date": month_end.isoformat(),
        "prev_year": prev_month_end.year,
        "prev_month": prev_month_end.month,
        "next_year": next_month_start.year,
        "next_month": next_month_start.month,
        "timezone": pharmacy.timezone,
        "weekly_breakdown": list(week_map.values()),
        "daily_breakdown": list(day_map.values()),
        **core,
    }


# ---------------------------------------------------------------------------
# Compatibility helpers preserved for Pharmacy Dashboard & existing endpoints
# ---------------------------------------------------------------------------

def resolve_date_range(
    period: str = "month",
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> tuple[date, date, date, date]:
    today = datetime.now(timezone.utc).date()
    if period == "custom" and start_date and end_date:
        span = max(1, (end_date - start_date).days + 1)
        prev_end = start_date - timedelta(days=1)
        prev_start = prev_end - timedelta(days=span - 1)
        return start_date, end_date, prev_start, prev_end
    if period == "today":
        return today, today, today - timedelta(days=1), today - timedelta(days=1)
    if period == "week":
        wk_start = today - timedelta(days=today.weekday())
        return wk_start, today, wk_start - timedelta(days=7), wk_start - timedelta(days=1)
    m_start = today.replace(day=1)
    prev_end = m_start - timedelta(days=1)
    return m_start, today, prev_end.replace(day=1), prev_end


def get_sales_overview(
    db: Session,
    pharmacy_id: str,
    period: str = "month",
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> dict:
    pharmacy = db.get(PharmacyProfile, pharmacy_id)
    cur_start, cur_end, prev_start, prev_end = resolve_date_range(period, start_date, end_date)
    sales_cur = _fetch_completed_sales_local(db, pharmacy, cur_start, cur_end)
    sales_prev = _fetch_completed_sales_local(db, pharmacy, prev_start, prev_end)

    core = _compute_period_core(db, pharmacy, sales_cur)
    prev_amt = round(sum(float(s.final_amount) for s, _ in sales_prev), 2)
    cur_amt = core["summary"]["total_sales_amount"]
    comp_pct = round(((cur_amt - prev_amt) / prev_amt) * 100, 1) if prev_amt > 0 else None

    return {
        "period": period,
        "start_date": cur_start.isoformat(),
        "end_date": cur_end.isoformat(),
        **core["summary"],
        "previous_period_sales_amount": prev_amt if sales_prev else None,
        "period_change_pct": comp_pct,
        "comparison_message": None if sales_prev else "Insufficient historical data.",
    }


def get_daily_sales(
    db: Session,
    pharmacy_id: str,
    period: str = "month",
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> dict:
    pharmacy = db.get(PharmacyProfile, pharmacy_id)
    cur_start, cur_end, _, _ = resolve_date_range(period, start_date, end_date)
    sales_cur = _fetch_completed_sales_local(db, pharmacy, cur_start, cur_end)
    buckets: dict[str, dict] = {}
    for s, local_dt in sales_cur:
        key = local_dt.date().isoformat()
        b = buckets.setdefault(key, {"date": key, "sales_amount": 0.0, "bills_count": 0, "units_sold": 0})
        b["sales_amount"] = round(b["sales_amount"] + float(s.final_amount), 2)
        b["bills_count"] += 1
        b["units_sold"] += s.total_quantity
    return {"items": list(buckets.values())}


def get_weekly_sales(
    db: Session,
    pharmacy_id: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> dict:
    pharmacy = db.get(PharmacyProfile, pharmacy_id)
    today = datetime.now(_get_tz(pharmacy.timezone)).date()
    s_d = start_date or (today - timedelta(days=56))
    e_d = end_date or today
    sales_cur = _fetch_completed_sales_local(db, pharmacy, s_d, e_d)
    buckets: dict[str, dict] = {}
    for s, local_dt in sales_cur:
        iso_y, iso_w, _ = local_dt.isocalendar()
        wk_key = f"{iso_y}-W{iso_w:02d}"
        b = buckets.setdefault(wk_key, {"week": wk_key, "sales_amount": 0.0, "bills_count": 0, "units_sold": 0})
        b["sales_amount"] = round(b["sales_amount"] + float(s.final_amount), 2)
        b["bills_count"] += 1
        b["units_sold"] += s.total_quantity
    rows = list(buckets.values())
    comp = None
    msg = "Insufficient historical data."
    if len(rows) >= 2 and rows[-2]["sales_amount"] > 0:
        comp = round(((rows[-1]["sales_amount"] - rows[-2]["sales_amount"]) / rows[-2]["sales_amount"]) * 100, 1)
        msg = None
    return {"items": rows, "week_over_week_change_pct": comp, "comparison_message": msg}


def get_monthly_sales(db: Session, pharmacy_id: str) -> dict:
    pharmacy = db.get(PharmacyProfile, pharmacy_id)
    today = datetime.now(_get_tz(pharmacy.timezone)).date()
    s_d = (today - timedelta(days=365)).replace(day=1)
    sales_cur = _fetch_completed_sales_local(db, pharmacy, s_d, today)
    buckets: dict[str, dict] = {}
    for s, local_dt in sales_cur:
        m_key = local_dt.strftime("%Y-%m")
        b = buckets.setdefault(m_key, {"month": m_key, "sales_amount": 0.0, "bills_count": 0, "units_sold": 0})
        b["sales_amount"] = round(b["sales_amount"] + float(s.final_amount), 2)
        b["bills_count"] += 1
        b["units_sold"] += s.total_quantity
    rows = list(buckets.values())
    comp = None
    msg = "Insufficient historical data."
    if len(rows) >= 2 and rows[-2]["sales_amount"] > 0:
        comp = round(((rows[-1]["sales_amount"] - rows[-2]["sales_amount"]) / rows[-2]["sales_amount"]) * 100, 1)
        msg = None
    return {"items": rows, "month_over_month_change_pct": comp, "comparison_message": msg}


def get_brand_rankings(
    db: Session,
    pharmacy_id: str,
    period: str = "month",
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> dict:
    pharmacy = db.get(PharmacyProfile, pharmacy_id)
    cur_start, cur_end, _, _ = resolve_date_range(period, start_date, end_date)
    sales_cur = _fetch_completed_sales_local(db, pharmacy, cur_start, cur_end)
    core = _compute_period_core(db, pharmacy, sales_cur)
    return {
        "total_units_sold": core["summary"]["total_units_sold"],
        "top_brands": core["top_selling_brands"],
        "least_brands": core["least_selling_brands"],
    }


def get_medicine_sales_breakdown(
    db: Session,
    pharmacy_id: str,
    period: str = "month",
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> dict:
    pharmacy = db.get(PharmacyProfile, pharmacy_id)
    cur_start, cur_end, _, _ = resolve_date_range(period, start_date, end_date)
    sales_cur = _fetch_completed_sales_local(db, pharmacy, cur_start, cur_end)
    core = _compute_period_core(db, pharmacy, sales_cur)
    rows = core["medicine_sales"]
    return {
        "best_selling": [r for r in rows if r["units_sold"] > 0][:10],
        "least_selling": sorted(rows, key=lambda x: (x["units_sold"], x["revenue"]))[:10],
        "items": rows,
    }


def get_stock_and_ai_insights(
    db: Session,
    pharmacy_id: str,
    period: str = "month",
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> dict:
    overview = get_sales_overview(db, pharmacy_id, period, start_date, end_date)
    brands_data = get_brand_rankings(db, pharmacy_id, period, start_date, end_date)
    meds_data = get_medicine_sales_breakdown(db, pharmacy_id, period, start_date, end_date)

    inv_items = (
        db.query(InventoryItem)
        .options(
            joinedload(InventoryItem.brand).joinedload(MedicineBrand.medicine),
            joinedload(InventoryItem.batches),
        )
        .filter(InventoryItem.pharmacy_id == pharmacy_id, InventoryItem.deleted_at.is_(None))
        .all()
    )

    total_stock_units = sum(i.available_quantity for i in inv_items)
    low_stock = [
        {
            "inventory_item_id": i.id,
            "medicine_id": i.brand.medicine_id,
            "brand_name": i.brand.brand_name,
            "medicine_name": i.brand.medicine.display_name,
            "available_quantity": i.available_quantity,
            "low_stock_threshold": i.low_stock_threshold,
        }
        for i in inv_items
        if i.stock_status == StockStatus.LOW_STOCK
    ]
    out_of_stock = [
        {
            "inventory_item_id": i.id,
            "medicine_id": i.brand.medicine_id,
            "brand_name": i.brand.brand_name,
            "medicine_name": i.brand.medicine.display_name,
            "stock_status": i.stock_status.value,
        }
        for i in inv_items
        if i.stock_status in (StockStatus.OUT_OF_STOCK, StockStatus.UNAVAILABLE)
    ]

    cutoff = date.today() + timedelta(days=90)
    expiring_batches = []
    for i in inv_items:
        for b in i.batches:
            if b.quantity > 0 and b.expiry_date <= cutoff:
                expiring_batches.append({
                    "brand_name": i.brand.brand_name,
                    "medicine_name": i.brand.medicine.display_name,
                    "batch_number": b.batch_number,
                    "expiry_date": b.expiry_date.isoformat(),
                    "quantity": b.quantity,
                })

    txns = (
        db.query(InventoryTransaction)
        .filter(InventoryTransaction.pharmacy_id == pharmacy_id)
        .order_by(InventoryTransaction.created_at.desc())
        .limit(20)
        .all()
    )
    movements = [
        {
            "id": t.id,
            "medicine_id": t.medicine_id,
            "txn_type": t.txn_type.value,
            "quantity_delta": t.quantity_delta,
            "previous_stock": t.previous_stock,
            "balance_after": t.balance_after,
            "reference_sale_id": t.reference_id,
            "notes": t.notes,
            "created_at": t.created_at.isoformat(),
        }
        for t in txns
    ]

    fast_moving = meds_data["best_selling"][:5]
    slow_moving = [m for m in meds_data["least_selling"] if m["units_sold"] == 0][:5]

    insights: list[str] = []
    if brands_data["top_brands"]:
        top_b = brands_data["top_brands"][0]
        insights.append(
            f"Your highest-selling brand in the selected period is {top_b['brand_name']} ({top_b['units_sold']} units sold)."
        )
    if fast_moving:
        top_m = fast_moving[0]
        insights.append(
            f"{top_m['medicine_name']} recorded the highest number of units sold ({top_m['units_sold']} units)."
        )
    if low_stock:
        ls = low_stock[0]
        insights.append(
            f"{ls['brand_name']} ({ls['medicine_name']}) has a low remaining stock of {ls['available_quantity']} units (threshold: {ls['low_stock_threshold']})."
        )
    if slow_moving:
        sm = slow_moving[0]
        insights.append(
            f"{sm['medicine_name']} has not recorded any sales during the selected period."
        )
    if overview["period_change_pct"] is not None:
        direction = "increased" if overview["period_change_pct"] >= 0 else "decreased"
        insights.append(
            f"Sales {direction} by {abs(overview['period_change_pct'])}% compared with the previous period."
        )

    return {
        "stock_summary": {
            "total_stock_units": total_stock_units,
            "low_stock_count": len(low_stock),
            "out_of_stock_count": len(out_of_stock),
            "expiring_within_90d_count": len(expiring_batches),
        },
        "low_stock_medicines": low_stock,
        "out_of_stock_medicines": out_of_stock,
        "fast_moving_medicines": fast_moving,
        "slow_moving_medicines": slow_moving,
        "expiring_batches": expiring_batches,
        "recent_stock_movements": movements,
        "data_backed_insights": insights,
    }
