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


def test_tesseract_clear_blurry_pdf_and_fallback_ocr_scenarios(client, monkeypatch):
    """Test clear image, blurry image, multi-medicine, scanned PDF via PyMuPDF, invalid file, and OCR failure fallback."""
    import httpx
    import pymupdf
    import pytesseract
    from app.core.config import get_settings

    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")

    # Helper to create real prescription PNGs (clear or Gaussian-blurred)
    def _make_rx_png(blur: bool = False) -> bytes:
        from PIL import ImageFilter

        img = Image.new("RGB", (1400, 700), color="white")
        draw = ImageDraw.Draw(img)
        try:
            font = ImageFont.truetype("arial.ttf", 36)
        except Exception:
            font = ImageFont.load_default()
        y = 40
        for ln in (
            "City Care Hospital",
            "Dr. Meera Iyer MBBS",
            "Patient: Test Patient Age: 30",
            "Tab Dolo 650 - 10 tabs",
            "Cap Pantoprazole 40 mg Enteric Coated - 15 caps",
        ):
            draw.text((60, y), ln, fill="black", font=font)
            y += 90
        if blur:
            img = img.filter(ImageFilter.GaussianBlur(radius=6))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return buf.getvalue()

    def _build_tess_dict(lines_with_conf):
        out = {"text": [], "conf": [], "block_num": [], "par_num": [], "line_num": []}
        for idx, (text_ln, conf_pct) in enumerate(lines_with_conf, start=1):
            for word in text_ln.split():
                out["text"].append(word)
                out["conf"].append(conf_pct)
                out["block_num"].append(1)
                out["par_num"].append(1)
                out["line_num"].append(idx)
        return out

    monkeypatch.setattr("app.ai.ocr_service._find_tesseract_cmd", lambda _cmd="": "tesseract")
    monkeypatch.setattr(pytesseract, "get_tesseract_version", lambda: "5.3.0")

    # 1. Clear multi-medicine image (including brand Dolo 650 -> matched to Paracetamol)
    monkeypatch.setattr(
        pytesseract,
        "image_to_data",
        lambda *args, **kwargs: _build_tess_dict([
            ("City Care Hospital", 94),
            ("Dr. Meera Iyer MBBS", 92),
            ("Tab Dolo 650 - 10 tabs", 91),
            ("Cap Pantoprazole 40 mg Enteric Coated - 15 caps", 89),
        ]),
    )
    clear_res = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={"file": ("clear_rx.png", _make_rx_png(blur=False), "image/png")},
    )
    assert clear_res.status_code == 201, clear_res.text
    clear_body = clear_res.json()
    assert clear_body["ai_job"]["provider_name"] == "tesseract_ocr"
    assert len(clear_body["items"]) == 2
    assert clear_body["items"][0]["brand_name"] == "Dolo 650"
    assert clear_body["items"][0]["active_ingredient"] == "Paracetamol"
    assert clear_body["items"][0]["strength"] == "650 mg"
    assert clear_body["items"][0]["quantity"] == 10
    assert clear_body["items"][0]["matched_medicine_id"] is not None
    assert clear_body["items"][1]["active_ingredient"] == "Pantoprazole"
    assert clear_body["items"][1]["matched_medicine_id"] is not None

    # 2. Blurry image -> low sharpness triggers Needs verification (LOW_CONFIDENCE)
    monkeypatch.setattr(
        pytesseract,
        "image_to_data",
        lambda *args, **kwargs: _build_tess_dict([("Tab Atorvastatin 10 mg - 10 tabs", 52)]),
    )
    blur_res = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={"file": ("blurry_rx.jpg", _make_rx_png(blur=True), "image/jpeg")},
    )
    assert blur_res.status_code == 201
    blur_body = blur_res.json()
    assert blur_body["status"] == "REVIEW_REQUIRED"
    assert blur_body["items"][0]["review_status"] == "LOW_CONFIDENCE"
    assert blur_body["items"][0]["ocr_confidence"] < 0.72

    # 3. Scanned image-only PDF converted via PyMuPDF + Tesseract OCR
    pdf_doc = pymupdf.open()
    page = pdf_doc.new_page(width=612, height=792)
    page.insert_image(pymupdf.Rect(30, 30, 580, 350), stream=_make_rx_png(blur=False))
    scanned_pdf = pdf_doc.tobytes()
    pdf_doc.close()

    monkeypatch.setattr(
        pytesseract,
        "image_to_data",
        lambda *args, **kwargs: _build_tess_dict([("Tab Telmisartan 40 mg - 15 tabs", 90)]),
    )
    pdf_res = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={"file": ("scanned_rx.pdf", scanned_pdf, "application/pdf")},
    )
    assert pdf_res.status_code == 201, pdf_res.text
    pdf_body = pdf_res.json()
    assert [it["extracted_name"] for it in pdf_body["items"]] == ["Telmisartan"]
    assert pdf_body["items"][0]["matched_medicine_id"] is not None

    # 4. Invalid file extension rejected cleanly
    bad_ext = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={"file": ("bad.exe", b"MZ-invalid", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    # 5. OCR failure fallback when remote Tesseract service is down -> FAILED job, zero fabricated items
    monkeypatch.setenv("OCR_SERVICE_URL", "https://pharmiq-ocr.example.vercel.app")
    monkeypatch.setenv("OCR_SERVICE_TOKEN", "test-secret")
    get_settings.cache_clear()
    try:
        def _fail_post(*args, **kwargs):
            raise httpx.ConnectError("connection refused")

        monkeypatch.setattr(httpx.Client, "post", _fail_post)
        unique_buf = io.BytesIO()
        Image.new("RGB", (640, 320), color="ivory").save(unique_buf, format="PNG")
        fail_res = client.post(
            "/api/v1/prescriptions/upload",
            headers=patient_hdrs,
            files={"file": ("rx_fail.png", unique_buf.getvalue(), "image/png")},
        )
        assert fail_res.status_code == 201
        fail_body = fail_res.json()
        assert fail_body["status"] == "FAILED"
        assert fail_body["ai_job"]["status"] == "FAILED"
        assert fail_body["items"] == []
    finally:
        monkeypatch.delenv("OCR_SERVICE_URL", raising=False)
        monkeypatch.delenv("OCR_SERVICE_TOKEN", raising=False)
        get_settings.cache_clear()
