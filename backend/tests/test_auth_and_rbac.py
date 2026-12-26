"""Tests for authentication, token rotation, strict 3-role RBAC, and data isolation."""

from tests.conftest import auth_header


def test_admin_self_registration_forbidden(client):
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Rogue Admin",
            "email": "rogue@pharmiq.demo",
            "mobile_number": "+919999999999",
            "password": "Password@123",
            "role": "ADMIN",
            "consent_accepted": True,
        },
    )
    assert resp.status_code == 403
    assert resp.json()["error"]["code"] == "ADMIN_SELF_REGISTER_FORBIDDEN"


def test_patient_register_otp_refresh_and_logout(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Test Patient",
            "email": "newpatient@pharmiq.demo",
            "mobile_number": "+919111122223",
            "password": "StrongPass@123",
            "role": "PATIENT",
            "consent_accepted": True,
        },
    )
    assert reg.status_code == 201, reg.text
    body = reg.json()
    assert body["user"]["role"] == "PATIENT"
    otp = body["demo_otp_hint"]
    assert otp

    ver = client.post(
        "/api/v1/auth/verify-otp",
        json={"target": "+919111122223", "otp_code": otp, "purpose": "REGISTER"},
    )
    assert ver.status_code == 200
    assert ver.json()["verified"] is True

    ref = client.post("/api/v1/auth/refresh", json={"refresh_token": body["refresh_token"]})
    assert ref.status_code == 200
    new_access = ref.json()["access_token"]
    new_refresh = ref.json()["refresh_token"]

    reused = client.post("/api/v1/auth/refresh", json={"refresh_token": body["refresh_token"]})
    assert reused.status_code == 401

    out = client.post(
        "/api/v1/auth/logout",
        json={"refresh_token": new_refresh},
        headers={"Authorization": f"Bearer {new_access}"},
    )
    assert out.status_code == 200


def test_strict_rbac_enforcement_across_three_roles(client):
    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    owner_hdrs = auth_header(client, "owner@pharmiq.demo", "Owner@123")
    admin_hdrs = auth_header(client, "admin@pharmiq.demo", "Admin@123")

    assert client.get("/api/v1/pharmacy/dashboard", headers=patient_hdrs).status_code == 403
    assert client.get("/api/v1/admin/dashboard", headers=patient_hdrs).status_code == 403

    assert client.get("/api/v1/patients/me", headers=owner_hdrs).status_code == 403
    assert client.get("/api/v1/admin/pharmacies/pending", headers=owner_hdrs).status_code == 403

    assert client.get("/api/v1/patients/me", headers=admin_hdrs).status_code == 403
    assert client.get("/api/v1/pharmacy/inventory", headers=admin_hdrs).status_code == 403
    assert client.get("/api/v1/admin/dashboard", headers=admin_hdrs).status_code == 200


def test_prescription_access_isolation_between_patients(client):
    p1_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    p2_hdrs = auth_header(client, "patient2@pharmiq.demo", "Patient@123")

    upload = client.post(
        "/api/v1/prescriptions/upload",
        headers=p1_hdrs,
        files={"file": ("rx_p1.png", b"RX_TEXT:\nTab Paracetamol 650 mg - 10 tabs", "image/png")},
    )
    assert upload.status_code == 201, upload.text
    rx_id = upload.json()["id"]

    assert client.get(f"/api/v1/prescriptions/{rx_id}", headers=p1_hdrs).status_code == 200

    denied = client.get(f"/api/v1/prescriptions/{rx_id}", headers=p2_hdrs)
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "PRESCRIPTION_ACCESS_DENIED"


def test_pharmacy_data_isolation_between_owners(client):
    owner1_hdrs = auth_header(client, "owner@pharmiq.demo", "Owner@123")
    owner2_hdrs = auth_header(client, "owner2@pharmiq.demo", "Owner@123")

    inv1 = client.get("/api/v1/pharmacy/inventory", headers=owner1_hdrs).json()["items"]
    assert len(inv1) > 0
    owner1_item_id = inv1[0]["id"]

    patch = client.patch(
        f"/api/v1/pharmacy/inventory/{owner1_item_id}",
        headers=owner2_hdrs,
        json={"selling_price": 1.0},
    )
    assert patch.status_code == 404
