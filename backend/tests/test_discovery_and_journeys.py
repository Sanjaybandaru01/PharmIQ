"""End-to-end tests for Patient discovery workflows, Owner inventory updates, Admin controls, and reservation removal."""

from tests.conftest import auth_header


def test_reservation_endpoints_completely_removed(client):
    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    assert client.get("/api/v1/reservations", headers=patient_hdrs).status_code == 404
    assert client.post("/api/v1/baskets/compare", json={}).status_code == 404


def test_manual_medicine_search_filters_and_sorting(client):
    # Price ascending vs descending
    asc = client.get(
        "/api/v1/medicines/search",
        params={"q": "Paracetamol", "sort_by": "price_asc", "availability": "in_stock"},
    )
    assert asc.status_code == 200
    asc_prices = [item["price"] for item in asc.json()["items"]]
    assert len(asc_prices) >= 2
    assert asc_prices == sorted(asc_prices)

    desc = client.get(
        "/api/v1/medicines/search",
        params={"q": "Paracetamol", "sort_by": "price_desc", "availability": "in_stock"},
    )
    assert desc.status_code == 200
    desc_prices = [item["price"] for item in desc.json()["items"]]
    assert desc_prices == sorted(desc_prices, reverse=True)

    # Distance ascending
    dist_asc = client.get(
        "/api/v1/medicines/search",
        params={"q": "Paracetamol", "lat": 12.9716, "lng": 77.6412, "sort_by": "distance_asc"},
    )
    dists = [item["distance_km"] for item in dist_asc.json()["items"]]
    assert dists == sorted(dists)

    # Out-of-stock filter returns clear unavailability message
    oos = client.get(
        "/api/v1/medicines/search",
        params={"availability": "out_of_stock"},
    )
    assert oos.status_code == 200
    assert len(oos.json()["items"]) >= 1
    assert oos.json()["items"][0]["availability_message"] == "Currently unavailable at this pharmacy."


def test_complete_three_role_discovery_e2e_journey(client):
    # 1. Pharmacy owner registers new account & submits pharmacy registration
    reg_owner = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "E2E Pharmacy Owner",
            "email": "e2e.owner@pharmiq.demo",
            "mobile_number": "+919555511111",
            "password": "Password@123",
            "role": "PHARMACY_OWNER",
            "consent_accepted": True,
        },
    )
    assert reg_owner.status_code == 201
    owner_hdrs = {"Authorization": f"Bearer {reg_owner.json()['access_token']}"}

    reg_ph = client.post(
        "/api/v1/pharmacy/register-json",
        headers=owner_hdrs,
        json={
            "name": "Jayanagar Care Pharmacy (E2E)",
            "owner_name": "E2E Pharmacy Owner",
            "contact_number": "+919555511111",
            "email": "e2e.owner@pharmiq.demo",
            "address_line_1": "14, 11th Main, Jayanagar 4th Block",
            "city": "Bengaluru",
            "state": "Karnataka",
            "postal_code": "560011",
            "latitude": 12.9250,
            "longitude": 77.5938,
            "licence_number": "KA-BLR-E2E-9001",
        },
    )
    assert reg_ph.status_code == 201
    pharmacy_id = reg_ph.json()["id"]
    assert reg_ph.json()["verification_status"] == "PENDING"

    # 2. Admin reviews pending pharmacies and approves it
    admin_hdrs = auth_header(client, "admin@pharmiq.demo", "Admin@123")
    pending = client.get("/api/v1/admin/pharmacies/pending", headers=admin_hdrs).json()["items"]
    assert any(p["id"] == pharmacy_id for p in pending)

    approve = client.patch(
        f"/api/v1/admin/pharmacies/{pharmacy_id}/verification",
        headers=admin_hdrs,
        json={"status": "APPROVED", "hours_verified": True},
    )
    assert approve.status_code == 200
    assert approve.json()["verification_status"] == "APPROVED"

    # 3. Owner adds inventory & updates price; patient search immediately reflects update
    cat = client.get("/api/v1/medicines/catalogue").json()["items"]
    pcm_med = next(m for m in cat if "Paracetamol" in m["display_name"])
    pcm_brand_id = pcm_med["brands"][0]["id"]

    added = client.post(
        "/api/v1/pharmacy/inventory",
        headers=owner_hdrs,
        json={
            "brand_id": pcm_brand_id,
            "available_quantity": 25,
            "selling_price": 27.0,
            "batch_number": "E2E-B1",
            "expiry_date": "2028-05-01",
        },
    )
    assert added.status_code == 201
    inv_id = added.json()["id"]

    updated_inv = client.patch(
        f"/api/v1/pharmacy/inventory/{inv_id}",
        headers=owner_hdrs,
        json={"selling_price": 24.5, "available_quantity": 30},
    )
    assert updated_inv.status_code == 200
    assert updated_inv.json()["selling_price"] == 24.5

    # 4. Patient uploads prescription, confirms, and queries availability by medicine_ids
    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    upload = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={"file": ("rx.png", b"RX_TEXT:\nTab Paracetamol 650 mg - 10 tabs", "image/png")},
    )
    assert upload.status_code == 201
    rx = upload.json()
    matched_id = rx["items"][0]["matched_medicine_id"]
    assert matched_id == pcm_med["id"]

    search = client.get(
        "/api/v1/medicines/search",
        params={"medicine_ids": matched_id, "lat": 12.925, "lng": 77.594},
    ).json()
    found = next(o for o in search["items"] if o["pharmacy_id"] == pharmacy_id)
    assert found["price"] == 24.5
    assert found["available_quantity"] == 30
