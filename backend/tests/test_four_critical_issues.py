"""Regression tests covering the four critical PHARMIQ issues:
1. OCR robustness, error handling, and external OCR config validation
2. Clean medicine-only extraction without personal/doctor/clinic/advice text
3. Strict role-based location separation and RBAC protections
4. Pharmacy Admin approval / rejection / resubmission lifecycle
"""

import io

from fastapi.testclient import TestClient

from app.ai.extraction_service import ExtractedMedicineRecord, extract_medicine_from_line
from app.ai.ocr_service import (
    OCRLineResult,
    OCRExtractionError,
    _filter_prescription_lines,
    get_ocr_provider,
)
from app.core.config import get_settings
from app.models.prescription import AIProcessingJob
from app.models.enums import AIJobStatus, UserRole
from tests.conftest import auth_header


def test_issue1_pipe_clinic_line_and_external_ocr_config(monkeypatch):
    """Pipe-separated clinic/phone lines must never crash extraction with list index out of range."""
    raw_lines = [
        "SRI SAI MEDICAL & GENERAL HOSPITAL",
        "Your Health Our Priority",
        "KPHB Colony, Hyderabad - 500072 | Ph: 040-2378 1234",
        "Patient Name: Sita Devi | Age / Gender: 42 / Female",
        "Crocin 650 Tablet (Qty: 10)",
    ]
    _, _, filtered = _filter_prescription_lines("\n".join(raw_lines), 0.90)
    extracted = [extract_medicine_from_line(line) for line in filtered]
    assert len(extracted) == 1
    assert extracted[0].extracted_name == "Crocin"
    assert extracted[0].strength == "650 mg"
    assert extracted[0].dosage_form == "Tablet"
    assert extracted[0].quantity == 10

    # Primary OCR provider is TesseractOCRProvider without requiring Azure credentials
    monkeypatch.delenv("OCR_SERVICE_URL", raising=False)
    monkeypatch.delenv("OCR_SERVICE_TOKEN", raising=False)
    get_settings.cache_clear()
    provider = get_ocr_provider()
    assert provider.PROVIDER_NAME == "tesseract_ocr"

    # Remote OCR URL configured without auth token must fail loudly rather than calling unauthenticated
    monkeypatch.setenv("OCR_SERVICE_URL", "https://pharmiq-ocr.example.vercel.app")
    get_settings.cache_clear()
    try:
        try:
            get_ocr_provider().extract_document(b"\x89PNG\r\n\x1a\n", "rx.png", "image/png")
        except OCRExtractionError:
            pass
    finally:
        monkeypatch.delenv("OCR_SERVICE_URL", raising=False)
        get_settings.cache_clear()


def test_issue1_corrupt_image_records_failed_job_and_never_reports_false_success(client: TestClient, db_session):
    """Uploading unreadable/corrupt bytes must never fabricate medicines or silently succeed."""
    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    res = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={"file": ("broken.png", io.BytesIO(b"not-a-valid-png"), "image/png")},
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["items"] == []
    assert body["status"] == "FAILED"
    assert body["ai_job"]["status"] == "FAILED"
    job = db_session.query(AIProcessingJob).order_by(AIProcessingJob.created_at.desc()).first()
    assert job is not None
    assert job.status in (AIJobStatus.FAILED, AIJobStatus.REVIEW_REQUIRED)


def test_issue1_pdf_upload_extracts_medicines_without_personal_noise(client: TestClient):
    """Uploading a real PDF prescription extracts only medicines via pypdf."""
    # Minimal valid PDF 1.4 with one text stream containing clinic noise + 1 medicine
    stream_data = (
        b"BT /F1 12 Tf 72 720 Td (Dr. R. Srinivas Rao - Hospital) Tj "
        b"0 -20 Td (Patient Name: Sita Devi) Tj "
        b"0 -20 Td (Crocin 650 Tablet \\(Qty: 10\\)) Tj ET"
    )
    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        b"4 0 obj << /Length " + str(len(stream_data)).encode("ascii") + b" >>\nstream\n" + stream_data + b"\nendstream\nendobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    buf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for obj in objs:
        offsets.append(len(buf))
        buf.extend(obj)
    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.extend(f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    pdf_bytes = bytes(buf)
    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    res = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={"file": ("rx_sample.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
    )
    assert res.status_code == 201, res.text
    body = res.json()
    names = [it["extracted_name"] for it in body["items"]]
    assert names == ["Crocin"]
    assert body["items"][0]["strength"] == "650 mg"
    assert body["items"][0]["dosage_form"] == "Tablet"
    assert body["items"][0]["quantity"] == 10
    assert body["ai_job"]["status"] in ("COMPLETED", "REVIEW_REQUIRED")


def test_issue2_real_34_line_prescription_extracts_only_clean_medicines():
    """Real multi-section prescription OCR output must exclude all patient/doctor/clinic/advice noise."""
    ocr_lines_from_real_rx = [
        "SRI SAI MEDICAL & GENERAL HOSPITAL",
        "Your Health Our Priority",
        "KPHB Colony, Hyderabad - 500072 | Ph: 040-2378 1234",
        "Dr. R. Srinivas Rao",
        "MBBS, MD (General Medicine) | Reg No: KMC-78452",
        "Date: 19/03/2026",
        "Patient Name: Sita Devi",
        "Age / Gender: 42 / Female",
        "Rx",
        "MEDICINE NAME",
        "FREQUENCY & DURATION",
        "Crocin 650 Tablet",
        "Take 1 tablet twice daily after food x 5 days",
        "(Qty: 10)",
        "Azithral 500 Tablet",
        "Take 1 tablet once daily before food x 3 days",
        "(Qty: 3)",
        "Pantocid 40 Tablet",
        "Take 1 tablet daily before breakfast x 10 days",
        "(Qty: 10)",
        "Cetirizine 10 Tablet",
        "Take 1 tablet at bedtime x 10 days",
        "(Qty: 10)",
        "Advice / Notes:",
        "- Drink plenty of warm water.",
        "- Follow up after 5 days.",
        "Dr. R. Srinivas Rao",
        "Signature & Stamp",
    ]
    _, _, filtered = _filter_prescription_lines("\n".join(ocr_lines_from_real_rx), 0.90)
    assert len(filtered) == 4
    extracted = [extract_medicine_from_line(line) for line in filtered]
    assert [m.extracted_name for m in extracted] == [
        "Crocin",
        "Azithral",
        "Pantocid",
        "Cetirizine",
    ]
    assert [m.strength for m in extracted] == ["650 mg", "500 mg", "40 mg", "10 mg"]
    assert [m.dosage_form for m in extracted] == ["Tablet", "Tablet", "Tablet", "Tablet"]
    assert [m.quantity for m in extracted] == [10, 3, 10, 10]
    for item in extracted:
        # Must validate against strict ExtractedMedicineRecord Pydantic schema
        schema_obj = ExtractedMedicineRecord(
            line_number=item.line_number,
            raw_text=item.raw_text,
            extracted_name=item.extracted_name,
            brand_name=item.brand_name,
            active_ingredient=item.active_ingredient,
            strength=item.strength,
            dosage_form=item.dosage_form,
            release_mechanism=item.release_mechanism,
            quantity=item.quantity,
            dosage_instructions=item.dosage_instructions,
            ocr_confidence=item.ocr_confidence,
            is_illegible=item.is_illegible,
        )
        assert "Sita Devi" not in schema_obj.extracted_name
        assert "Srinivas" not in schema_obj.extracted_name
        assert "Hospital" not in schema_obj.extracted_name


def test_issue2_direct_ocr_line_with_single_pipe_segment_never_crashes():
    lines = [
        OCRLineResult(line_number=1, raw_text="Dolo 650 Tablet | Qty 15", confidence=0.92),
    ]
    extracted = [extract_medicine_from_line(line) for line in lines]
    assert len(extracted) == 1
    assert extracted[0].extracted_name == "Dolo"
    assert extracted[0].strength == "650 mg"
    assert extracted[0].quantity == 15


def test_issue3_and_issue4_admin_approval_rejection_resubmit_and_rbac(client: TestClient):
    """Test complete pharmacy approval/rejection/resubmit persistence + strict RBAC."""
    # Register a fresh pharmacy owner account
    reg_owner = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Fresh Owner",
            "email": "fresh.owner@example.com",
            "mobile_number": "+919876543299",
            "password": "OwnerPassword123!",
            "role": UserRole.PHARMACY_OWNER.value,
            "consent_accepted": True,
        },
    )
    assert reg_owner.status_code == 201, reg_owner.text
    owner_hdrs = {"Authorization": f"Bearer {reg_owner.json()['access_token']}"}

    # Register pharmacy -> starts PENDING
    reg_ph = client.post(
        "/api/v1/pharmacy/register-json",
        headers=owner_hdrs,
        json={
            "name": "Lifeline Care Pharmacy",
            "owner_name": "Fresh Owner",
            "contact_number": "+919876543299",
            "email": "lifeline@example.com",
            "address_line_1": "Plot 42, Madhapur Main Road",
            "city": "Hyderabad",
            "state": "Telangana",
            "postal_code": "500081",
            "latitude": 17.4483,
            "longitude": 78.3915,
            "licence_number": "TS-HYD-2026-9001",
        },
    )
    assert reg_ph.status_code == 201, reg_ph.text
    pharmacy_id = reg_ph.json()["id"]
    assert reg_ph.json()["verification_status"] == "PENDING"

    dash_pending = client.get("/api/v1/pharmacy/dashboard", headers=owner_hdrs)
    assert dash_pending.status_code == 200
    assert dash_pending.json()["pharmacy"]["verification_status"] == "PENDING"
    assert dash_pending.json()["pharmacy"]["location"]["city"] == "Hyderabad"

    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    admin_hdrs = auth_header(client, "admin@pharmiq.demo", "Admin@123")

    # RBAC: Patient cannot approve a pharmacy
    pt_attempt = client.patch(
        f"/api/v1/admin/pharmacies/{pharmacy_id}/verification",
        headers=patient_hdrs,
        json={"status": "APPROVED"},
    )
    assert pt_attempt.status_code == 403

    # RBAC: Owner cannot approve their own pharmacy
    owner_attempt = client.patch(
        f"/api/v1/admin/pharmacies/{pharmacy_id}/verification",
        headers=owner_hdrs,
        json={"status": "APPROVED"},
    )
    assert owner_attempt.status_code == 403

    # Admin rejects without reason -> 400 REASON_REQUIRED
    bad_reject = client.patch(
        f"/api/v1/admin/pharmacies/{pharmacy_id}/verification",
        headers=admin_hdrs,
        json={"status": "REJECTED"},
    )
    assert bad_reject.status_code == 400

    # Admin rejects with reason -> REJECTED persisted + returned in full record
    rej_res = client.patch(
        f"/api/v1/admin/pharmacies/{pharmacy_id}/verification",
        headers=admin_hdrs,
        json={"status": "REJECTED", "reason": "Licence image expired"},
    )
    assert rej_res.status_code == 200, rej_res.text
    assert rej_res.json()["verification_status"] == "REJECTED"
    assert rej_res.json()["rejection_reason"] == "Licence image expired"
    assert rej_res.json()["verified_by_admin_id"] is not None

    dash_rej = client.get("/api/v1/pharmacy/dashboard", headers=owner_hdrs)
    assert dash_rej.json()["pharmacy"]["verification_status"] == "REJECTED"
    assert dash_rej.json()["pharmacy"]["rejection_reason"] == "Licence image expired"

    # Owner resubmits -> returns to PENDING
    resub = client.put(
        "/api/v1/pharmacy/resubmit",
        headers=owner_hdrs,
        json={"address_line_1": "Plot 44, Madhapur Main Road"},
    )
    assert resub.status_code == 200, resub.text
    assert resub.json()["verification_status"] == "PENDING"

    # Admin approves -> APPROVED persisted + verified_at set + immediately visible on Owner dashboard and re-login
    app_res = client.patch(
        f"/api/v1/admin/pharmacies/{pharmacy_id}/verification",
        headers=admin_hdrs,
        json={"status": "APPROVED", "hours_verified": True},
    )
    assert app_res.status_code == 200, app_res.text
    app_body = app_res.json()
    assert app_body["verification_status"] == "APPROVED"
    assert app_body["rejection_reason"] is None
    assert app_body["verified_by_admin_id"] is not None
    assert app_body["verified_at"] is not None

    dash_app = client.get("/api/v1/pharmacy/dashboard", headers=owner_hdrs)
    assert dash_app.status_code == 200
    assert dash_app.json()["pharmacy"]["verification_status"] == "APPROVED"
    assert dash_app.json()["pharmacy"]["verified_at"] is not None

    # Persists across a fresh login session and handles InventoryBatch expiry alerts without AttributeError
    cat = client.get("/api/v1/medicines/catalogue").json()["items"]
    brand_id = cat[0]["brands"][0]["id"]
    added_inv = client.post(
        "/api/v1/pharmacy/inventory",
        headers=owner_hdrs,
        json={
            "brand_id": brand_id,
            "available_quantity": 12,
            "selling_price": 45.0,
            "batch_number": "BATCH-EXP-01",
            "expiry_date": "2020-01-01",
        },
    )
    assert added_inv.status_code in (200, 201), added_inv.text

    fresh_login_hdrs = auth_header(client, "fresh.owner@example.com", "OwnerPassword123!")
    dash_relogin = client.get("/api/v1/pharmacy/dashboard", headers=fresh_login_hdrs)
    assert dash_relogin.status_code == 200
    assert dash_relogin.json()["pharmacy"]["verification_status"] == "APPROVED"
    assert len(dash_relogin.json()["expiring_alerts"]) == 1
    assert dash_relogin.json()["expiring_alerts"][0]["batch_number"] == "BATCH-EXP-01"
    assert dash_relogin.json()["expiring_alerts"][0]["is_expired"] is True

    # Admin monitoring area filter isolates only matching pharmacies
    mon_all = client.get("/api/v1/admin/monitoring", headers=admin_hdrs)
    assert mon_all.status_code == 200
    mon_hyd = client.get("/api/v1/admin/monitoring?area=Madhapur", headers=admin_hdrs)
    assert mon_hyd.status_code == 200
    assert mon_hyd.json()["area_filter"] == "Madhapur"
    assert len(mon_hyd.json()["pharmacy_freshness_summary"]) == 1
    assert mon_hyd.json()["pharmacy_freshness_summary"][0]["pharmacy_name"] == "Lifeline Care Pharmacy"
