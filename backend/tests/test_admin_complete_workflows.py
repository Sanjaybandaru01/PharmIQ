"""End-to-end backend tests for complete Admin dashboard, verification queues, users/owners isolation, catalogue CRUD, and audit logs."""

from fastapi.testclient import TestClient

from app.models.enums import UserRole
from tests.conftest import auth_header


def _register_and_submit_pharmacy(client: TestClient, *, idx: int, name: str, city: str) -> tuple[str, str]:
    reg_owner = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": f"Owner {idx}",
            "email": f"owner.wf{idx}@example.com",
            "mobile_number": f"+91987650000{idx}",
            "password": "OwnerPassword123!",
            "role": UserRole.PHARMACY_OWNER.value,
            "consent_accepted": True,
        },
    )
    assert reg_owner.status_code == 201, reg_owner.text
    owner_hdrs = {"Authorization": f"Bearer {reg_owner.json()['access_token']}"}
    reg_ph = client.post(
        "/api/v1/pharmacy/register-json",
        headers=owner_hdrs,
        json={
            "name": name,
            "owner_name": f"Owner {idx}",
            "contact_number": f"+91987650000{idx}",
            "email": f"ph.wf{idx}@example.com",
            "address_line_1": f"{idx}0 Main Road",
            "city": city,
            "state": "Telangana",
            "postal_code": "500072",
            "latitude": 17.44 + idx * 0.01,
            "longitude": 78.39 + idx * 0.01,
            "licence_number": f"TS-WF-2026-00{idx}",
        },
    )
    assert reg_ph.status_code == 201, reg_ph.text
    return reg_ph.json()["id"], reg_owner.json()["user"]["id"]


def test_complete_admin_verification_queue_counts_and_double_transition_guards(client: TestClient):
    admin_hdrs = auth_header(client, "admin@pharmiq.demo", "Admin@123")
    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")

    ph_a_id, _ = _register_and_submit_pharmacy(client, idx=1, name="Alpha Pending Pharmacy", city="Medchal")
    ph_b_id, _ = _register_and_submit_pharmacy(client, idx=2, name="Beta Pending Pharmacy", city="KPHB")

    dash_before = client.get("/api/v1/admin/dashboard", headers=admin_hdrs).json()["kpis"]
    pending_before = dash_before["pending_pharmacy_verifications"]
    approved_before = dash_before["approved_pharmacies"]
    rejected_before = dash_before["rejected_pharmacies"]

    # Both appear in PENDING list
    pending_list = client.get("/api/v1/admin/pharmacies?status=PENDING", headers=admin_hdrs).json()["items"]
    pending_ids = {p["id"] for p in pending_list}
    assert ph_a_id in pending_ids
    assert ph_b_id in pending_ids

    # Approve Beta -> Beta leaves PENDING immediately and appears in APPROVED
    app_b = client.patch(
        f"/api/v1/admin/pharmacies/{ph_b_id}/verification",
        headers=admin_hdrs,
        json={"status": "APPROVED", "hours_verified": True},
    )
    assert app_b.status_code == 200, app_b.text
    assert app_b.json()["verification_status"] == "APPROVED"

    # Double approval must return 409 Conflict
    dup_app = client.patch(
        f"/api/v1/admin/pharmacies/{ph_b_id}/verification",
        headers=admin_hdrs,
        json={"status": "APPROVED"},
    )
    assert dup_app.status_code == 409

    pending_after_app = client.get("/api/v1/admin/pharmacies?status=PENDING", headers=admin_hdrs).json()["items"]
    assert all(p["id"] != ph_b_id for p in pending_after_app)
    assert any(p["id"] == ph_a_id for p in pending_after_app)

    approved_list = client.get("/api/v1/admin/pharmacies?status=APPROVED", headers=admin_hdrs).json()["items"]
    assert any(p["id"] == ph_b_id for p in approved_list)
    assert all(p["verification_status"] == "APPROVED" for p in approved_list)

    # Reject Alpha -> Alpha leaves PENDING and appears in REJECTED
    rej_a = client.patch(
        f"/api/v1/admin/pharmacies/{ph_a_id}/verification",
        headers=admin_hdrs,
        json={"status": "REJECTED", "reason": "Unclear licence scan"},
    )
    assert rej_a.status_code == 200, rej_a.text
    assert rej_a.json()["verification_status"] == "REJECTED"

    # Double rejection blocked with 409 Conflict
    dup_rej = client.patch(
        f"/api/v1/admin/pharmacies/{ph_a_id}/verification",
        headers=admin_hdrs,
        json={"status": "REJECTED", "reason": "Still unclear"},
    )
    assert dup_rej.status_code == 409

    rejected_list = client.get("/api/v1/admin/pharmacies?status=REJECTED", headers=admin_hdrs).json()["items"]
    assert any(p["id"] == ph_a_id and p["rejection_reason"] == "Unclear licence scan" for p in rejected_list)
    assert all(p["verification_status"] == "REJECTED" for p in rejected_list)

    pending_final = client.get("/api/v1/admin/pharmacies?status=PENDING", headers=admin_hdrs).json()["items"]
    assert all(p["id"] not in (ph_a_id, ph_b_id) for p in pending_final)

    # Dashboard KPI counts reflect exact updates
    dash_after = client.get("/api/v1/admin/dashboard", headers=admin_hdrs).json()["kpis"]
    assert dash_after["pending_pharmacy_verifications"] == pending_before - 2
    assert dash_after["approved_pharmacies"] == approved_before + 1
    assert dash_after["rejected_pharmacies"] == rejected_before + 1

    # Non-admin blocked from admin endpoints
    assert client.get("/api/v1/admin/owners", headers=patient_hdrs).status_code == 403


def test_admin_users_owners_separation_catalogue_crud_and_audit_logs(client: TestClient):
    admin_hdrs = auth_header(client, "admin@pharmiq.demo", "Admin@123")
    _register_and_submit_pharmacy(client, idx=3, name="Gamma Health Pharmacy", city="Miyapur")

    # Users filtered by PATIENT excludes pharmacy owners and admins
    patients_only = client.get("/api/v1/admin/users?role=PATIENT", headers=admin_hdrs).json()["items"]
    assert len(patients_only) >= 1
    assert all(u["role"] == "PATIENT" for u in patients_only)
    assert all("owner.wf3@example.com" != u["email"] for u in patients_only)

    # Owners endpoint pairs each owner strictly with their own pharmacy
    owners = client.get("/api/v1/admin/owners?q=owner.wf3", headers=admin_hdrs).json()["items"]
    assert len(owners) == 1
    assert owners[0]["email"] == "owner.wf3@example.com"
    assert owners[0]["pharmacy"]["name"] == "Gamma Health Pharmacy"

    # Catalogue Create -> Edit -> Deactivate
    created = client.post(
        "/api/v1/admin/medicines",
        headers=admin_hdrs,
        json={
            "generic_name": "Montelukast",
            "display_name": "Montelukast 10 mg Tablet",
            "dosage_form": "Tablet",
            "route": "Oral",
            "release_mechanism": "Immediate Release",
            "strength_summary": "10 mg",
            "ingredients": [{"ingredient_name": "Montelukast", "strength_value": 10, "strength_unit": "mg"}],
            "initial_brand_name": "Montair 10",
            "mrp_reference_price": 180.0,
        },
    )
    assert created.status_code == 201, created.text
    med_id = created.json()["id"]

    updated = client.patch(
        f"/api/v1/admin/medicines/{med_id}",
        headers=admin_hdrs,
        json={"display_name": "Montelukast Sodium 10 mg Tablet"},
    )
    assert updated.status_code == 200
    assert updated.json()["display_name"] == "Montelukast Sodium 10 mg Tablet"

    deactivated = client.delete(f"/api/v1/admin/medicines/{med_id}", headers=admin_hdrs)
    assert deactivated.status_code == 200
    assert deactivated.json()["deactivated"] is True

    meds_after = client.get("/api/v1/admin/medicines?q=Montelukast", headers=admin_hdrs).json()["items"]
    assert all(m["id"] != med_id for m in meds_after)

    logs = client.get("/api/v1/admin/audit-logs?limit=20", headers=admin_hdrs).json()["items"]
    actions = {l["action"] for l in logs}
    assert "MEDICINE_CATALOGUE_ADDED" in actions
    assert "MEDICINE_CATALOGUE_UPDATED" in actions
    assert "MEDICINE_CATALOGUE_DEACTIVATED" in actions
