"""Tests for strict role-based location separation (Patient, Pharmacy Owner, Admin)."""

from tests.conftest import auth_header


def test_patient_pharmacy_admin_location_isolation(client):
    patient_hdrs = auth_header(client, "patient@pharmiq.demo", "Patient@123")
    owner_hdrs = auth_header(client, "owner@pharmiq.demo", "Owner@123")
    admin_hdrs = auth_header(client, "admin@pharmiq.demo", "Admin@123")

    # 1. Patient updates selected location independently
    patch_pt = client.patch(
        "/api/v1/patients/me",
        headers=patient_hdrs,
        json={
            "selected_latitude": 12.9352,
            "selected_longitude": 77.6245,
            "selected_address": "4th Block Koramangala, Bengaluru",
            "default_city": "Bengaluru",
        },
    )
    assert patch_pt.status_code == 200, patch_pt.text
    me_pt = client.get("/api/v1/patients/me", headers=patient_hdrs).json()
    assert me_pt["profile"]["patient_id"]
    assert me_pt["profile"]["selected_latitude"] == 12.9352
    assert me_pt["profile"]["selected_longitude"] == 77.6245
    assert me_pt["profile"]["selected_address"] == "4th Block Koramangala, Bengaluru"

    # Nearby pharmacy list reflects patient's Koramangala selection (Koramangala Wellness Chemists closest)
    near_krm = client.get("/api/v1/pharmacies/nearby?lat=12.9352&lng=77.6245", headers=patient_hdrs).json()["items"]
    assert "Koramangala" in near_krm[0]["name"]

    # Changing patient location to Indiranagar updates nearest pharmacy results without altering pharmacy coords
    near_ind = client.get("/api/v1/pharmacies/nearby?lat=12.9784&lng=77.6408", headers=patient_hdrs).json()["items"]
    assert "Indiranagar" in near_ind[0]["name"]

    # 2. Pharmacy business location remains completely independent of patient coordinates
    owner_settings_before = client.get("/api/v1/pharmacy/settings", headers=owner_hdrs).json()
    assert owner_settings_before["location"]["latitude"] == 12.9784
    assert owner_settings_before["location"]["longitude"] == 77.6408

    # Pharmacy Owner explicitly updates business location in Settings
    upd_owner = client.patch(
        "/api/v1/pharmacy/settings",
        headers=owner_hdrs,
        json={
            "address_line_1": "99, CMH Road, Indiranagar",
            "city": "Bengaluru",
            "latitude": 12.9801,
            "longitude": 77.6415,
        },
    )
    assert upd_owner.status_code == 200
    owner_settings_after = client.get("/api/v1/pharmacy/settings", headers=owner_hdrs).json()
    assert owner_settings_after["location"]["latitude"] == 12.9801
    assert owner_settings_after["location"]["address_line_1"] == "99, CMH Road, Indiranagar"

    # Patient's saved location remained Koramangala (unaffected by owner update)
    me_pt_after = client.get("/api/v1/patients/me", headers=patient_hdrs).json()
    assert me_pt_after["profile"]["selected_latitude"] == 12.9352

    # 3. Admin can filter pharmacies by area without inheriting any user/pharmacy location
    admin_filtered = client.get("/api/v1/admin/pharmacies?area=Koramangala", headers=admin_hdrs)
    assert admin_filtered.status_code == 200
    filtered_items = admin_filtered.json()["items"]
    assert len(filtered_items) == 1
    assert "Koramangala" in filtered_items[0]["name"]
