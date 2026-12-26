"""Tests for AI OCR extraction, non-fabrication, safety uncertainty handling, and formulation matching."""

import io
from PIL import Image

from app.ai.matching_engine import match_medicine_formulation
from app.ai.safety_uncertainty import UNCLEAR_MEDICINE_WARNING
from tests.conftest import auth_header


def test_formulation_matching_enforces_exact_strength_form_and_release(db_session):
    exact = match_medicine_formulation(
        db_session,
        ingredient_text="Metformin Hydrochloride",
        strength_text="500 mg",
        dosage_form="Tablet",
        release_mechanism="Sustained Release",
    )
    assert exact.match_type == "EXACT_FORMULATION"
    assert exact.medicine is not None
    assert "Sustained Release" in exact.medicine.display_name

    # Immediate Release must NOT match Sustained Release
    mismatch_rel = match_medicine_formulation(
        db_session,
        ingredient_text="Metformin",
        strength_text="500 mg",
        dosage_form="Tablet",
        release_mechanism="Immediate Release",
    )
    assert mismatch_rel.match_type == "INGREDIENT_ONLY_MISMATCH"
    assert mismatch_rel.medicine is None

    # Paracetamol 500 mg must NOT auto-suggest Paracetamol 650 mg
    mismatch_str = match_medicine_formulation(
        db_session,
        ingredient_text="Paracetamol",
        strength_text="500 mg",
        dosage_form="Tablet",
        release_mechanism="Immediate Release",
    )
    assert mismatch_str.match_type == "INGREDIENT_ONLY_MISMATCH"
    assert mismatch_str.medicine is None


def test_blank_image_never_fabricates_medicines(client, monkeypatch):
    import pytesseract

    monkeypatch.setattr("app.ai.ocr_service._find_tesseract_cmd", lambda _cmd="": "tesseract")
    monkeypatch.setattr(
        pytesseract,
        "image_to_data",
        lambda *args, **kwargs: {"text": [], "conf": [], "block_num": [], "par_num": [], "line_num": []},
    )
    monkeypatch.setattr(pytesseract, "get_tesseract_version", lambda: "5.3.0")

    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    buf = io.BytesIO()
    Image.new("RGB", (200, 100), color="white").save(buf, format="PNG")
    buf.seek(0)

    upload = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={"file": ("blank.png", buf.read(), "image/png")},
    )
    assert upload.status_code == 201, upload.text
    rx = upload.json()
    assert rx["status"] == "REVIEW_REQUIRED"
    assert rx["prescriber_name"] is None
    assert len(rx["items"]) == 1
    assert rx["items"][0]["extracted_name"] == ""
    assert rx["items"][0]["matched_medicine_id"] is None


def test_unclear_prescription_flags_warning_and_supports_patient_correction(client):
    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")

    upload = client.post(
        "/api/v1/prescriptions/upload",
        headers=patient_hdrs,
        files={
            "file": (
                "unclear_rx.png",
                b"RX_TEXT:\nTab Paracetamol 650 mg 1-0-1 - 10 tabs\n[UNCLEAR] Tab Atorva?? ?? mg",
                "image/png",
            )
        },
    )
    assert upload.status_code == 201, upload.text
    rx = upload.json()
    assert rx["status"] == "REVIEW_REQUIRED"
    assert rx["ai_job"]["requires_professional_review"] is True

    items = rx["items"]
    assert len(items) == 2
    assert items[0]["matched_medicine_id"] is not None
    assert items[0]["dosage_instructions"] == "1-0-1"
    assert items[0]["quantity"] == 10
    # Unreadable line has null quantity and explicit uncertainty warning
    assert items[1]["quantity"] is None
    assert items[1]["review_status"] == "LOW_CONFIDENCE"
    assert UNCLEAR_MEDICINE_WARNING in items[1]["safety_warning"]

    patch = client.patch(
        f"/api/v1/prescriptions/{rx['id']}/items",
        headers=patient_hdrs,
        json={
            "confirm_prescription_review": True,
            "items": [
                {
                    "id": items[1]["id"],
                    "extracted_name": "Atorvastatin",
                    "active_ingredient": "Atorvastatin",
                    "strength": "10 mg",
                    "dosage_form": "Tablet",
                    "release_mechanism": "Immediate Release",
                    "confirm_verified": True,
                }
            ],
        },
    )
    assert patch.status_code == 200, patch.text
    updated = patch.json()
    assert updated["status"] == "CONFIRMED_BY_PATIENT"
    corrected_item = updated["items"][1]
    assert corrected_item["patient_corrected"] is True
    assert corrected_item["matched_medicine_id"] is not None
    assert corrected_item["review_status"] == "PATIENT_VERIFIED"

    admin_hdrs = auth_header(client, "admin@pharmiq.demo", "Admin@123")
    metrics = client.get("/api/v1/admin/ai/metrics", headers=admin_hdrs)
    assert metrics.status_code == 200
    assert metrics.json()["patient_corrections_recorded"] >= 1
