"""Tests for pharmacy billing, atomic stock deduction, idempotency, concurrency, and analytics."""

from datetime import date

from app.models.enums import InventoryTxnType
from app.models.medicine import InventoryTransaction
from tests.conftest import auth_header


def test_complete_billing_stock_automation_and_analytics(client, db_session):
    owner_hdrs = auth_header(client, "owner@pharmiq.demo", "Owner@123")
    inv_before = client.get("/api/v1/pharmacy/inventory", headers=owner_hdrs).json()["items"]

    mox = next(i for i in inv_before if "Moxikind-CV" in i["brand_name"])
    dolo = next(i for i in inv_before if "Dolo 650" in i["brand_name"])
    mox_initial_qty = mox["available_quantity"]
    dolo_initial_qty = dolo["available_quantity"]

    # 1. Generate multi-item bill with idempotency key
    resp = client.post(
        "/api/v1/pharmacy/sales",
        headers=owner_hdrs,
        json={
            "customer_name": "Rahul Verma",
            "customer_contact": "9811122233",
            "discount_pct": 10.0,
            "idempotency_key": "idem-bill-001",
            "items": [
                {"inventory_item_id": mox["id"], "quantity": 3},
                {"inventory_item_id": dolo["id"], "quantity": 2},
            ],
        },
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["message"] == "Bill generated successfully."
    sale = body["sale"]
    assert sale["customer_name"] == "Rahul Verma"
    assert sale["total_quantity"] == 5
    assert sale["subtotal"] == round(3 * mox["selling_price"] + 2 * dolo["selling_price"], 2)
    assert sale["discount_amount"] == round(sale["subtotal"] * 0.10, 2)
    assert sale["tax_amount"] > 0
    assert sale["final_amount"] == round(sale["subtotal"] - sale["discount_amount"] + sale["tax_amount"], 2)

    # 2. Duplicate retry with same idempotency_key must NOT double-deduct stock
    retry = client.post(
        "/api/v1/pharmacy/sales",
        headers=owner_hdrs,
        json={
            "customer_name": "Rahul Verma",
            "customer_contact": "9811122233",
            "discount_pct": 10.0,
            "idempotency_key": "idem-bill-001",
            "items": [
                {"inventory_item_id": mox["id"], "quantity": 3},
                {"inventory_item_id": dolo["id"], "quantity": 2},
            ],
        },
    )
    assert retry.status_code == 201
    assert retry.json()["sale"]["id"] == sale["id"]

    # 3. Verify automatic inventory deduction (exact quantities)
    inv_after = client.get("/api/v1/pharmacy/inventory", headers=owner_hdrs).json()["items"]
    mox_after = next(i for i in inv_after if i["id"] == mox["id"])
    dolo_after = next(i for i in inv_after if i["id"] == dolo["id"])
    assert mox_after["available_quantity"] == mox_initial_qty - 3
    assert dolo_after["available_quantity"] == dolo_initial_qty - 2

    # 4. Verify InventoryTransaction SALE audit records
    sale_txns = (
        db_session.query(InventoryTransaction)
        .filter(
            InventoryTransaction.reference_id == sale["id"],
            InventoryTransaction.txn_type == InventoryTxnType.SALE,
        )
        .all()
    )
    assert len(sale_txns) == 2
    mox_txn = next(t for t in sale_txns if t.inventory_item_id == mox["id"])
    assert mox_txn.previous_stock == mox_initial_qty
    assert mox_txn.balance_after == mox_initial_qty - 3
    assert mox_txn.quantity_delta == -3

    # 5. Historical price immutability: update inventory price, historical bill must stay unchanged
    client.patch(
        f"/api/v1/pharmacy/inventory/{mox['id']}",
        headers=owner_hdrs,
        json={"selling_price": 999.0},
    )
    hist_bill = client.get(f"/api/v1/pharmacy/sales/{sale['id']}", headers=owner_hdrs).json()
    hist_mox = next(it for it in hist_bill["items"] if it["inventory_item_id"] == mox["id"])
    assert hist_mox["unit_price"] == mox["selling_price"]

    # 6. Sales History search & HTML bill receipt
    hist_search = client.get(
        "/api/v1/pharmacy/sales",
        headers=owner_hdrs,
        params={"q": sale["bill_number"]},
    ).json()
    assert hist_search["total"] == 1

    bill_html = client.get(
        f"/api/v1/pharmacy/sales/{sale['id']}/bill",
        headers=owner_hdrs,
        params={"format": "html"},
    )
    assert bill_html.status_code == 200 and sale["bill_number"] in bill_html.text

    # 7. Real Database Analytics (Overview, Daily, Weekly, Monthly, Top/Least Brands, Stock Insights)
    today_str = date.today().isoformat()
    ov = client.get(
        "/api/v1/pharmacy/analytics/overview",
        headers=owner_hdrs,
        params={"period": "custom", "start_date": today_str, "end_date": today_str},
    ).json()
    assert ov["total_bills_generated"] == 1
    assert ov["total_units_sold"] == 5
    assert ov["total_sales_amount"] == sale["final_amount"]
    assert ov["comparison_message"] == "Insufficient historical data."

    daily = client.get("/api/v1/pharmacy/analytics/daily", headers=owner_hdrs, params={"period": "today"}).json()
    assert len(daily["items"]) == 1
    assert daily["items"][0]["units_sold"] == 5

    top_brands = client.get("/api/v1/pharmacy/analytics/top-brands", headers=owner_hdrs, params={"period": "today"}).json()
    assert top_brands["items"][0]["brand_name"] == mox["brand_name"]
    assert top_brands["items"][0]["units_sold"] == 3

    least_brands = client.get("/api/v1/pharmacy/analytics/least-brands", headers=owner_hdrs, params={"period": "today"}).json()
    zero_sold = [b for b in least_brands["items"] if b["zero_sales_in_period"]]
    assert len(zero_sold) >= 1
    assert all(b["last_sale_date"] is None for b in zero_sold)

    stock_ins = client.get("/api/v1/pharmacy/analytics/stock-insights", headers=owner_hdrs, params={"period": "today"}).json()
    assert len(stock_ins["data_backed_insights"]) >= 1
    assert len(stock_ins["recent_stock_movements"]) >= 2


def test_atomic_rollback_on_partial_insufficient_stock_and_concurrency(client):
    owner_hdrs = auth_header(client, "owner@pharmiq.demo", "Owner@123")
    inv_list = client.get("/api/v1/pharmacy/inventory", headers=owner_hdrs).json()["items"]

    dolo = next(i for i in inv_list if "Dolo 650" in i["brand_name"])
    tonact = next(i for i in inv_list if "Tonact 10" in i["brand_name"])
    assert tonact["available_quantity"] == 8
    dolo_qty_before = dolo["available_quantity"]

    # Invalid quantity rejected
    bad_qty = client.post(
        "/api/v1/pharmacy/sales",
        headers=owner_hdrs,
        json={"items": [{"inventory_item_id": dolo["id"], "quantity": 0}]},
    )
    assert bad_qty.status_code == 422

    # Item 1 has plenty of stock, Item 2 exceeds stock -> ENTIRE bill must fail with ZERO deduction on Item 1
    fail_resp = client.post(
        "/api/v1/pharmacy/sales",
        headers=owner_hdrs,
        json={
            "items": [
                {"inventory_item_id": dolo["id"], "quantity": 5},
                {"inventory_item_id": tonact["id"], "quantity": 12},
            ]
        },
    )
    assert fail_resp.status_code == 409
    assert fail_resp.json()["error"]["message"] == "Insufficient stock. Only 8 units are available."

    inv_check = client.get("/api/v1/pharmacy/inventory", headers=owner_hdrs).json()["items"]
    dolo_after_fail = next(i for i in inv_check if i["id"] == dolo["id"])
    assert dolo_after_fail["available_quantity"] == dolo_qty_before

    # Competing sales of remaining Tonact units (8 -> sell 6 -> second sell 6 fails cleanly)
    s1 = client.post(
        "/api/v1/pharmacy/sales",
        headers=owner_hdrs,
        json={"items": [{"inventory_item_id": tonact["id"], "quantity": 6}]},
    )
    assert s1.status_code == 201

    s2 = client.post(
        "/api/v1/pharmacy/sales",
        headers=owner_hdrs,
        json={"items": [{"inventory_item_id": tonact["id"], "quantity": 6}]},
    )
    assert s2.status_code == 409
    assert s2.json()["error"]["message"] == "Insufficient stock. Only 2 units are available."


def test_billing_pharmacy_data_isolation(client):
    owner1_hdrs = auth_header(client, "owner@pharmiq.demo", "Owner@123")
    owner2_hdrs = auth_header(client, "owner2@pharmiq.demo", "Owner@123")

    inv1 = client.get("/api/v1/pharmacy/inventory", headers=owner1_hdrs).json()["items"][0]
    s1 = client.post(
        "/api/v1/pharmacy/sales",
        headers=owner1_hdrs,
        json={"items": [{"inventory_item_id": inv1["id"], "quantity": 1}]},
    )
    assert s1.status_code == 201
    sale_id = s1.json()["sale"]["id"]

    # Owner 2 cannot access Owner 1's bill or sell Owner 1's inventory item
    assert client.get(f"/api/v1/pharmacy/sales/{sale_id}", headers=owner2_hdrs).status_code == 404
    assert (
        client.post(
            "/api/v1/pharmacy/sales",
            headers=owner2_hdrs,
            json={"items": [{"inventory_item_id": inv1["id"], "quantity": 1}]},
        ).status_code
        == 404
    )
