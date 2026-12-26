"""Tests for production reference catalogue bootstrap, admin setup, current location API, and routing API."""

from unittest.mock import AsyncMock, patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.bootstrap import seed_reference_catalogue
from app.db.base import Base
from app.models.medicine import InventoryItem, MedicineCatalogue
from app.models.pharmacy import PharmacyProfile
from app.models.user import User


def test_bootstrap_reference_catalogue_has_zero_demo_users_or_pharmacies(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'fresh.db'}", future=True)
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()
    try:
        seed_reference_catalogue(db)
        assert db.query(MedicineCatalogue).count() > 0
        assert db.query(User).count() == 0
        assert db.query(PharmacyProfile).count() == 0
        assert db.query(InventoryItem).count() == 0
    finally:
        db.close()


def test_initial_admin_setup_works_once_and_locks_afterwards(client, db_session):
    from app.core.config import get_settings

    # Remove seeded test admin to simulate a fresh zero-admin installation
    db_session.query(User).filter(User.role == "ADMIN").delete()
    db_session.commit()

    settings = get_settings()
    orig_token = settings.ADMIN_SETUP_TOKEN
    try:
        # 1. Fail-closed when ADMIN_SETUP_TOKEN is not configured on the server
        settings.ADMIN_SETUP_TOKEN = ""
        status_disabled = client.get("/api/v1/auth/system-status")
        assert status_disabled.status_code == 200
        assert status_disabled.json() == {"has_admin": False, "setup_enabled": False}

        disabled_resp = client.post(
            "/api/v1/auth/setup-admin",
            json={
                "full_name": "Primary Operator",
                "email": "operator@pharmiq.in",
                "mobile_number": "+919900001111",
                "password": "StrongAdminPassword@123",
            },
        )
        assert disabled_resp.status_code == 403
        assert disabled_resp.json()["error"]["code"] == "ADMIN_SETUP_DISABLED"

        # 2. When ADMIN_SETUP_TOKEN is configured, missing or invalid token must fail
        settings.ADMIN_SETUP_TOKEN = "server-bootstrap-secret-9988"
        status_before = client.get("/api/v1/auth/system-status")
        assert status_before.status_code == 200
        assert status_before.json() == {"has_admin": False, "setup_enabled": True}
        assert "server-bootstrap-secret" not in status_before.text

        bad_token_resp = client.post(
            "/api/v1/auth/setup-admin",
            headers={"X-Admin-Setup-Token": "wrong-token"},
            json={
                "full_name": "Primary Operator",
                "email": "operator@pharmiq.in",
                "mobile_number": "+919900001111",
                "password": "StrongAdminPassword@123",
            },
        )
        assert bad_token_resp.status_code == 403
        assert bad_token_resp.json()["error"]["code"] == "INVALID_ADMIN_SETUP_TOKEN"

        # 3. Valid X-Admin-Setup-Token succeeds once and never leaks token
        create_resp = client.post(
            "/api/v1/auth/setup-admin",
            headers={"X-Admin-Setup-Token": "server-bootstrap-secret-9988"},
            json={
                "full_name": "Primary Operator",
                "email": "operator@pharmiq.in",
                "mobile_number": "+919900001111",
                "password": "StrongAdminPassword@123",
            },
        )
        assert create_resp.status_code == 201, create_resp.text
        assert create_resp.json()["user"]["role"] == "ADMIN"
        assert "server-bootstrap-secret" not in create_resp.text

        status_after = client.get("/api/v1/auth/system-status")
        assert status_after.json() == {"has_admin": True, "setup_enabled": False}

        # 4. Endpoint remains permanently locked even if the valid token is supplied again
        second_resp = client.post(
            "/api/v1/auth/setup-admin",
            headers={"X-Admin-Setup-Token": "server-bootstrap-secret-9988"},
            json={
                "full_name": "Second Operator",
                "email": "second@pharmiq.in",
                "mobile_number": "+919900002222",
                "password": "StrongAdminPassword@123",
            },
        )
        assert second_resp.status_code == 403
        assert second_resp.json()["error"]["code"] == "ADMIN_ALREADY_INITIALIZED"
    finally:
        settings.ADMIN_SETUP_TOKEN = orig_token


def test_current_location_geocode_route_and_optional_discovery(client):
    # 1. Discovery without lat/lng works cleanly and leaves distance_km as None
    nearby_no_coords = client.get("/api/v1/pharmacies/nearby")
    assert nearby_no_coords.status_code == 200
    assert len(nearby_no_coords.json()["items"]) > 0
    assert nearby_no_coords.json()["items"][0]["distance_km"] is None

    search_no_coords = client.get("/api/v1/medicines/search?q=Paracetamol")
    assert search_no_coords.status_code == 200
    assert len(search_no_coords.json()["items"]) > 0
    assert "pharmacy_lat" in search_no_coords.json()["items"][0]
    assert "pharmacy_lng" in search_no_coords.json()["items"][0]

    # 2. Current location with GPS coordinates uses reverse geocode
    with patch(
        "app.services.location_service.reverse_geocode",
        new=AsyncMock(
            return_value={
                "city": "Hyderabad",
                "locality": "Banjara Hills",
                "state": "Telangana",
                "postal_code": "500034",
                "formatted_address": "Banjara Hills, Hyderabad, Telangana",
                "label": "Banjara Hills, Hyderabad",
            }
        ),
    ):
        loc_resp = client.get("/api/v1/location/current?lat=17.4156&lng=78.4347")
        assert loc_resp.status_code == 200
        loc_data = loc_resp.json()
        assert loc_data["detected"] is True
        assert loc_data["source"] == "gps"
        assert loc_data["city"] == "Hyderabad"
        assert loc_data["label"] == "Banjara Hills, Hyderabad"

    # 3. Current location offline fallback gracefully returns GPS coordinates label
    with patch("app.services.location_service.reverse_geocode", new=AsyncMock(return_value=None)):
        loc_offline = client.get("/api/v1/location/current?lat=17.4156&lng=78.4347")
        assert loc_offline.status_code == 200
        assert loc_offline.json()["detected"] is True
        assert "17.4156" in loc_offline.json()["label"]

    # 4. Route API returns road distance, duration, steps, geometry, and map deep links
    class _FakeResp:
        status_code = 200

        def json(self):
            return {
                "routes": [
                    {
                        "distance": 3420.0,
                        "duration": 540.0,
                        "geometry": {"coordinates": [[78.4347, 17.4156], [78.45, 17.43]]},
                        "legs": [
                            {
                                "steps": [
                                    {
                                        "name": "Road No 1",
                                        "distance": 1200.0,
                                        "duration": 180.0,
                                        "maneuver": {"type": "depart", "modifier": "east"},
                                    },
                                    {
                                        "name": "",
                                        "distance": 0.0,
                                        "duration": 0.0,
                                        "maneuver": {"type": "arrive"},
                                    },
                                ]
                            }
                        ],
                    }
                ]
            }

    with patch("app.services.location_service.httpx.AsyncClient.get", new=AsyncMock(return_value=_FakeResp())):
        route_resp = client.get(
            "/api/v1/location/route?origin_lat=17.4156&origin_lng=78.4347&dest_lat=17.4300&dest_lng=78.4500&profile=driving"
        )
        assert route_resp.status_code == 200
        rt = route_resp.json()
        assert rt["source"] == "osrm_live"
        assert rt["distance_km"] == 3.42
        assert rt["duration_minutes"] == 9.0
        assert len(rt["geometry"]) == 2
        assert len(rt["steps"]) == 2
        assert "Road No 1" in rt["steps"][0]["instruction"]
        assert "google.com/maps/dir" in rt["google_maps_url"]
