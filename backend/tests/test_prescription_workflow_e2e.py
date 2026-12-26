"""End-to-end tests for the 3-step PHARMIQ prescription upload, verification, and availability workflow."""

import io
from PIL import Image, ImageDraw, ImageFont

from app.ai.ocr_service import _filter_prescription_lines
from tests.conftest import auth_header
from tests.test_csv_inventory_import import CSV_25_ITEMS


def test_ocr_filter_strips_personal_doctor_clinic_and_retains_medicines_only():
    raw_ocr = """
    City Care Multi-Speciality Hospital
    Address: 42 MG Road, Bengaluru - 560001
    Phone: +91 9811122233
    Dr. Ananya Mehta, MBBS, MD
    Reg. No: KMC-45678
    Date: 2026-12-23
    Patient Name: Rahul Sharma
    Age: 34 / Male
    BP: 120/80 mmHg
    Diagnosis: Viral Fever
    1. Tab Paracetamol 650 mg - 10 tabs
    2. Tab Cetirizine 10 mg Qty: 10
    3. Cap Pantoprazole 40 mg - 10 caps
    Signature
    """
    prescriber, rx_date, lines = _filter_prescription_lines(raw_ocr, default_conf=0.88)
    assert prescriber is None
    assert rx_date is None
    assert len(lines) == 3
    joined = " | ".join(l.raw_text for l in lines)
    assert "Paracetamol" in joined
    assert "Cetirizine" in joined
    assert "Pantoprazole" in joined
    for forbidden in ("Ananya", "Rahul", "Hospital", "KMC", "9811122233", "Viral Fever", "Signature"):
        assert forbidden not in joined


def test_complete_3_step_rx_upload_verify_confirm_and_csv_availability(client):
    # 1. Import the 25-item inventory CSV into Pharmacy 1 (owner1 @ Indiranagar)
    owner1_hdrs = auth_header(client, "owner@pharmiq.demo", "Owner@123")
    csv_upload = client.post(
        "/api/v1/pharmacy/inventory/import",
        headers=owner1_hdrs,
        files={"file": ("PHARMIQ_BULK_DEMO_INVENTORY_25_ITEMS.csv", CSV_25_ITEMS.encode("utf-8"), "text/csv")},
    )
    assert csv_upload.status_code == 200, csv_upload.text
    assert csv_upload.json()["inserted_count"] >= 24

    # 2. Patient uploads prescription containing personal metadata + medicines + unreadable line
    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    rx_payload = (
        b"RX_TEXT:\n"
        b"City Care Clinic\n"
        b"Dr. Vikram Rao, MBBS\n"
        b"Reg No: MCI-99887\n"
        b"Patient: Aarav Sharma\n"
        b"Age: 29 / Male\n"
        b"Phone: +919800000001\n"
        b"Date: 2026-12-23\n"
        b"1. Tab Dolo 650 (Paracetamol 650 mg) - 10 tabs\n"
        b"2. Tab Cetirizine 10 mg Qty: 10\n"
        b"3. Cap Pantoprazole 40 mg - 10 caps\n"
        b"[UNCLEAR] Tab Unk??\n"
        b"Signature\n"
    )
    upload = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={"file": ("rx_sample.png", rx_payload, "image/png")},
    )
    assert upload.status_code == 201, upload.text
    rx = upload.json()
    assert rx["prescriber_name"] is None
    assert rx["prescribed_date"] is None
    assert rx["status"] == "REVIEW_REQUIRED"

    # Only the 4 medicine lines extracted; no personal/doctor/clinic lines
    assert len(rx["items"]) == 4
    assert rx["items"][0]["extracted_name"] == "Paracetamol"
    assert rx["items"][0]["brand_name"] == "Dolo 650"
    assert rx["items"][0]["strength"] == "650 mg"
    assert rx["items"][0]["dosage_form"] == "Tablet"
    assert rx["items"][0]["quantity"] == 10

    assert rx["items"][1]["extracted_name"] == "Cetirizine"
    assert rx["items"][1]["strength"] == "10 mg"
    assert rx["items"][1]["dosage_form"] == "Tablet"
    assert rx["items"][1]["quantity"] == 10

    assert rx["items"][2]["extracted_name"] == "Pantoprazole"
    assert rx["items"][3]["review_status"] == "LOW_CONFIDENCE"

    # 3. Availability MUST be blocked before clicking Confirm Medicines
    blocked = client.get(
        f"/api/v1/prescriptions/{rx['id']}/availability?lat=12.9784&lng=77.6408",
        headers=patient_hdrs,
    )
    assert blocked.status_code == 400
    assert blocked.json()["error"]["code"] == "PRESCRIPTION_NOT_CONFIRMED"

    # 4. Patient verifies: removes unreadable line 4 and confirms medicines 1, 2, 3
    confirm = client.patch(
        f"/api/v1/prescriptions/{rx['id']}/items",
        headers=patient_hdrs,
        json={
            "confirm_prescription_review": True,
            "deleted_item_ids": [rx["items"][3]["id"]],
            "items": [
                {
                    "id": rx["items"][0]["id"],
                    "extracted_name": "Paracetamol",
                    "brand_name": "Dolo 650",
                    "active_ingredient": "Paracetamol",
                    "strength": "650 mg",
                    "dosage_form": "Tablet",
                    "quantity": 10,
                    "confirm_verified": True,
                },
                {
                    "id": rx["items"][1]["id"],
                    "extracted_name": "Cetirizine",
                    "active_ingredient": "Cetirizine",
                    "strength": "10 mg",
                    "dosage_form": "Tablet",
                    "quantity": 10,
                    "confirm_verified": True,
                },
                {
                    "id": rx["items"][2]["id"],
                    "extracted_name": "Pantoprazole",
                    "active_ingredient": "Pantoprazole",
                    "strength": "40 mg",
                    "dosage_form": "Capsule",
                    "quantity": 10,
                    "confirm_verified": True,
                },
            ],
        },
    )
    assert confirm.status_code == 200, confirm.text
    confirmed_rx = confirm.json()
    assert confirmed_rx["status"] == "CONFIRMED_BY_PATIENT"
    assert len(confirmed_rx["items"]) == 3

    # 5. Nearby pharmacy availability sorted nearest first
    avail = client.get(
        f"/api/v1/prescriptions/{rx['id']}/availability?lat=12.9784&lng=77.6408&radius_km=25&filter=nearest",
        headers=patient_hdrs,
    )
    assert avail.status_code == 200, avail.text
    cards = avail.json()["pharmacies"]
    assert len(cards) >= 2
    assert cards[0]["distance_km"] <= cards[1]["distance_km"]

    # Indiranagar MedCare Pharmacy (owner1 with CSV import) has Paracetamol 650 + Cetirizine 10 Available, Pantoprazole 40 Out of stock
    ph1_card = next(c for c in cards if "Indiranagar" in c["pharmacy_name"])
    pcm_status = next(m for m in ph1_card["medicines"] if m["medicine_name"] == "Paracetamol")
    cet_status = next(m for m in ph1_card["medicines"] if m["medicine_name"] == "Cetirizine")
    pan_status = next(m for m in ph1_card["medicines"] if m["medicine_name"] == "Pantoprazole")

    assert pcm_status["status"] == "AVAILABLE"
    assert pcm_status["brand_name"] == "Dolo 650"
    assert cet_status["status"] == "AVAILABLE"
    assert cet_status["brand_name"] == "Cetcip"
    assert pan_status["status"] == "OUT_OF_STOCK"
    assert ph1_card["availability_tier"] == "PARTIAL"

    # Filter all_available returns empty since neither pharmacy stocks all 3
    all_avail = client.get(
        f"/api/v1/prescriptions/{rx['id']}/availability?lat=12.9784&lng=77.6408&radius_km=25&filter=all_available",
        headers=patient_hdrs,
    )
    assert all_avail.status_code == 200
    assert all_avail.json()["total_pharmacies"] == 0

    # Faraway coordinates return 0 pharmacies inside 25 km
    far_avail = client.get(
        f"/api/v1/prescriptions/{rx['id']}/availability?lat=28.6139&lng=77.2090&radius_km=25",
        headers=patient_hdrs,
    )
    assert far_avail.status_code == 200
    assert far_avail.json()["total_pharmacies"] == 0


def test_real_png_prescription_image_upload_via_windows_ocr(client):
    """Render an actual prescription PNG image in memory, upload it, and verify OCR handles it cleanly."""
    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    img = Image.new("RGB", (1400, 700), color="white")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 36)
    except Exception:
        font = ImageFont.load_default()

    lines = [
        "City Care Hospital",
        "Dr. Meera Iyer MBBS",
        "Patient: Test Patient Age: 30",
        "Tab Paracetamol 650 mg - 10 tabs",
        "Tab Cetirizine 10 mg - 10 tabs",
    ]
    y = 40
    for ln in lines:
        draw.text((60, y), ln, fill="black", font=font)
        y += 90

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)

    resp = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={"file": ("sample_rx.png", buf.read(), "image/png")},
    )
    assert resp.status_code == 201, resp.text
    rx = resp.json()
    assert rx["prescriber_name"] is None
    assert rx["prescribed_date"] is None
    assert len(rx["items"]) >= 1
    # Verify non-medicine lines never leak into extracted items
    for item in rx["items"]:
        assert "Hospital" not in item["extracted_name"]
        assert "Meera Iyer" not in item["extracted_name"]
        assert "Age:" not in item["extracted_name"]
