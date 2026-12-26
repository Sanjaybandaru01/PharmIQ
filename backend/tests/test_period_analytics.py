"""Tests for isolated Daily, Weekly, and Monthly pharmacy analytics."""

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from app.models.sales import Sale
from tests.conftest import auth_header


def _create_sale(client, hdrs, inv_id: str, qty: int, customer_name: str, idem: str) -> dict:
    resp = client.post(
        "/api/v1/pharmacy/sales",
        headers=hdrs,
        json={
            "customer_name": customer_name,
            "customer_contact": "9988776655",
            "discount_pct": 0.0,
            "idempotency_key": idem,
            "items": [{"inventory_item_id": inv_id, "quantity": qty}],
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["sale"]


def test_daily_weekly_monthly_isolation_timezone_and_exclusions(client, db_session):
    owner_hdrs = auth_header(client, "owner@pharmiq.demo", "Owner@123")
    inv_items = client.get("/api/v1/pharmacy/inventory", headers=owner_hdrs).json()["items"]
    mox = next(i for i in inv_items if "Moxikind-CV" in i["brand_name"])
    dolo = next(i for i in inv_items if "Dolo 650" in i["brand_name"])

    # Create 4 sales across different dates and 1 cancelled sale
    s_today = _create_sale(client, owner_hdrs, dolo["id"], 2, "Today Patient", "iso-today")
    s_ist_edge = _create_sale(client, owner_hdrs, mox["id"], 1, "Late Night UTC", "iso-edge")
    s_same_week_mon = _create_sale(client, owner_hdrs, dolo["id"], 3, "Monday Same Week", "iso-mon")
    s_prev_month = _create_sale(client, owner_hdrs, mox["id"], 2, "Prev Month", "iso-prev-mo")
    s_cancelled = _create_sale(client, owner_hdrs, dolo["id"], 4, "Cancelled Bill", "iso-cancel")

    # Mutate timestamps cleanly:
    # - 2026-11-10 20:00 UTC == 2026-11-11 01:30 IST (must count ONLY on 2026-11-11 in Asia/Kolkata!)
    # - 2026-11-09 10:00 IST == Monday of the week containing Wed 2026-11-11 (2026-11-09 .. 2026-11-15)
    # - 2026-10-15 14:00 IST == Previous month (Oct 2026)
    # - s_cancelled kept today, marked CANCELLED -> must NEVER be counted anywhere
    ist = ZoneInfo("Asia/Kolkata")
    row_edge = db_session.query(Sale).filter(Sale.id == s_ist_edge["id"]).one()
    row_edge.created_at = datetime(2026, 11, 10, 20, 0, 0, tzinfo=timezone.utc)

    row_mon = db_session.query(Sale).filter(Sale.id == s_same_week_mon["id"]).one()
    row_mon.created_at = datetime(2026, 11, 9, 10, 0, 0, tzinfo=ist).astimezone(timezone.utc)

    row_prev_mo = db_session.query(Sale).filter(Sale.id == s_prev_month["id"]).one()
    row_prev_mo.created_at = datetime(2026, 10, 15, 14, 0, 0, tzinfo=ist).astimezone(timezone.utc)

    row_cancel = db_session.query(Sale).filter(Sale.id == s_cancelled["id"]).one()
    row_cancel.status = "CANCELLED"
    db_session.commit()

    # 1. Default Daily Analytics = Today (IST): only s_today counts, s_cancelled excluded
    daily_today = client.get("/api/v1/pharmacy/analytics/daily-report", headers=owner_hdrs)
    assert daily_today.status_code == 200
    dt_data = daily_today.json()
    assert dt_data["period_type"] == "daily"
    assert dt_data["summary"]["total_bills_generated"] == 1
    assert dt_data["summary"]["total_units_sold"] == 2
    assert dt_data["summary"]["total_sales_amount"] == round(s_today["final_amount"], 2)
    assert len(dt_data["transactions"]) == 1
    assert dt_data["transactions"][0]["bill_number"] == s_today["bill_number"]

    # 2. Timezone boundary: 2026-11-10 in IST has 0 sales; 2026-11-11 in IST has s_ist_edge
    daily_nov10 = client.get("/api/v1/pharmacy/analytics/daily-report?date=2026-11-10", headers=owner_hdrs)
    assert daily_nov10.status_code == 200
    d10 = daily_nov10.json()
    assert d10["has_sales"] is False
    assert d10["empty_message"] == "No sales recorded for this period"
    assert d10["summary"]["total_sales_amount"] == 0.0
    assert d10["summary"]["total_bills_generated"] == 0
    assert d10["summary"]["total_units_sold"] == 0

    daily_nov11 = client.get("/api/v1/pharmacy/analytics/daily-report?date=2026-11-11", headers=owner_hdrs)
    assert daily_nov11.status_code == 200
    d11 = daily_nov11.json()
    assert d11["has_sales"] is True
    assert d11["selected_date"] == "2026-11-11"
    assert d11["summary"]["total_bills_generated"] == 1
    assert d11["summary"]["total_units_sold"] == 1
    assert d11["summary"]["total_sales_amount"] == round(s_ist_edge["final_amount"], 2)

    # 3. Weekly Analytics for date 2026-11-11 -> full Mon-Sun week (2026-11-09 .. 2026-11-15)
    weekly_nov = client.get("/api/v1/pharmacy/analytics/weekly-report?date=2026-11-11", headers=owner_hdrs)
    assert weekly_nov.status_code == 200
    wn = weekly_nov.json()
    assert wn["period_type"] == "weekly"
    assert wn["week_start"] == "2026-11-09"
    assert wn["week_end"] == "2026-11-15"
    assert wn["summary"]["total_bills_generated"] == 2  # s_same_week_mon + s_ist_edge
    assert wn["summary"]["total_units_sold"] == 4  # 3 + 1
    assert wn["summary"]["total_sales_amount"] == round(
        s_same_week_mon["final_amount"] + s_ist_edge["final_amount"], 2
    )
    assert len(wn["daily_breakdown"]) == 7

    # 4. Monthly Analytics: Oct 2026 includes ONLY s_prev_month; Nov 2026 includes Nov bills; Sep 2026 empty
    monthly_oct = client.get("/api/v1/pharmacy/analytics/monthly-report?year=2026&month=10", headers=owner_hdrs)
    assert monthly_oct.status_code == 200
    mo = monthly_oct.json()
    assert mo["period_type"] == "monthly"
    assert mo["month_label"] == "October 2026"
    assert mo["summary"]["total_bills_generated"] == 1
    assert mo["summary"]["total_units_sold"] == 2
    assert mo["summary"]["total_sales_amount"] == round(s_prev_month["final_amount"], 2)

    monthly_sep = client.get("/api/v1/pharmacy/analytics/monthly-report?year=2026&month=9", headers=owner_hdrs)
    assert monthly_sep.status_code == 200
    ms = monthly_sep.json()
    assert ms["has_sales"] is False
    assert ms["empty_message"] == "No sales recorded for this period"
    assert ms["summary"]["total_sales_amount"] == 0.0
    assert ms["summary"]["total_bills_generated"] == 0
    assert ms["summary"]["total_units_sold"] == 0
    assert ms["summary"]["average_bill_value"] == 0.0

    # 5. Historical price immutability after changing current inventory price
    client.patch(
        f"/api/v1/pharmacy/inventory/{mox['id']}",
        headers=owner_hdrs,
        json={"selling_price": 999.0},
    )
    monthly_oct_after = client.get(
        "/api/v1/pharmacy/analytics/monthly-report?year=2026&month=10", headers=owner_hdrs
    ).json()
    assert monthly_oct_after["summary"]["total_sales_amount"] == round(s_prev_month["final_amount"], 2)
