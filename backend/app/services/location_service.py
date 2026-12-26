"""Live current location detection, reverse/forward geocoding, and OSRM road routing service."""

import ipaddress
import logging
from typing import Any, List, Optional

import httpx
from sqlalchemy.orm import Session, joinedload

from app.ai.availability_search import haversine_km
from app.models.enums import PharmacyVerificationStatus
from app.models.pharmacy import PharmacyProfile

logger = logging.getLogger(__name__)

USER_AGENT = "PHARMIQ/1.0 (https://pharmiq.local)"
HTTP_TIMEOUT_SECONDS = 4.5


def _is_public_ip(ip: Optional[str]) -> bool:
    if not ip:
        return False
    try:
        addr = ipaddress.ip_address(ip.split(",")[0].strip())
        return not (addr.is_private or addr.is_loopback or addr.is_reserved or addr.is_link_local)
    except ValueError:
        return False


def _format_step_instruction(step: dict[str, Any]) -> str:
    maneuver = step.get("maneuver") or {}
    m_type = (maneuver.get("type") or "continue").replace("_", " ").capitalize()
    modifier = maneuver.get("modifier")
    name = (step.get("name") or "").strip()
    if m_type.lower() == "depart":
        base = "Head"
        if modifier:
            base = f"Head {modifier}"
    elif m_type.lower() == "arrive":
        return "Arrive at pharmacy destination"
    elif modifier:
        base = f"{m_type} {modifier}"
    else:
        base = m_type
    return f"{base} onto {name}" if name else base


async def reverse_geocode(lat: float, lng: float) -> Optional[dict[str, Any]]:
    """Reverse-geocode WGS84 coordinates using OpenStreetMap Nominatim."""
    url = "https://nominatim.openstreetmap.org/reverse"
    params = {
        "format": "jsonv2",
        "lat": str(lat),
        "lon": str(lng),
        "addressdetails": "1",
    }
    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(url, params=params)
            if resp.status_code != 200:
                return None
            data = resp.json()
            addr = data.get("address") or {}
            locality = (
                addr.get("suburb")
                or addr.get("neighbourhood")
                or addr.get("colony")
                or addr.get("village")
                or addr.get("town")
                or addr.get("city_district")
            )
            city = addr.get("city") or addr.get("town") or addr.get("village") or addr.get("state_district")
            state = addr.get("state")
            postal_code = addr.get("postcode")
            road = addr.get("road") or addr.get("amenity") or addr.get("building")
            label_parts = [p for p in [road, locality, city] if p]
            label = ", ".join(dict.fromkeys(label_parts)) if label_parts else (data.get("display_name") or f"{lat:.4f}, {lng:.4f}")
            return {
                "city": city or locality or f"{lat:.4f}, {lng:.4f}",
                "locality": locality,
                "state": state,
                "postal_code": postal_code,
                "formatted_address": data.get("display_name") or label,
                "label": label,
            }
    except Exception as exc:
        logger.debug("Reverse geocoding unavailable: %s", exc)
        return None


async def detect_ip_location(client_ip: Optional[str]) -> Optional[dict[str, Any]]:
    """Detect approximate city coordinates via IP geolocation when browser GPS is unavailable."""
    target_url = f"https://ipapi.co/{client_ip.split(',')[0].strip()}/json/" if _is_public_ip(client_ip) else "https://ipapi.co/json/"
    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(target_url)
            if resp.status_code != 200:
                return None
            data = resp.json()
            if data.get("error") or data.get("latitude") is None or data.get("longitude") is None:
                return None
            lat = float(data["latitude"])
            lng = float(data["longitude"])
            city = data.get("city") or data.get("region") or "Detected Location"
            region = data.get("region")
            label = f"{city}, {region}" if region and region != city else city
            return {
                "detected": True,
                "source": "ip",
                "lat": round(lat, 6),
                "lng": round(lng, 6),
                "city": city,
                "state": region,
                "postal_code": data.get("postal"),
                "label": label,
                "formatted_address": label,
            }
    except Exception as exc:
        logger.debug("IP geolocation unavailable: %s", exc)
        return None


async def resolve_current_location(
    *,
    lat: Optional[float],
    lng: Optional[float],
    client_ip: Optional[str],
) -> dict[str, Any]:
    """Resolve real current location from GPS coordinates (reverse-geocoded) or IP lookup."""
    if lat is not None and lng is not None:
        rev = await reverse_geocode(lat, lng)
        if rev:
            return {
                "detected": True,
                "source": "gps",
                "reverse_geocoded": True,
                "lat": round(lat, 6),
                "lng": round(lng, 6),
                **rev,
            }
        coord_label = f"GPS ({lat:.4f}, {lng:.4f})"
        return {
            "detected": True,
            "source": "gps",
            "reverse_geocoded": False,
            "lat": round(lat, 6),
            "lng": round(lng, 6),
            "city": coord_label,
            "locality": None,
            "state": None,
            "postal_code": None,
            "label": coord_label,
            "formatted_address": coord_label,
        }

    ip_loc = await detect_ip_location(client_ip)
    if ip_loc:
        return ip_loc

    return {
        "detected": False,
        "source": "unavailable",
        "reverse_geocoded": False,
        "lat": None,
        "lng": None,
        "city": None,
        "locality": None,
        "state": None,
        "postal_code": None,
        "label": "Location not detected",
        "formatted_address": None,
    }


async def search_locations(db: Session, query: str) -> List[dict[str, Any]]:
    """Search real locations via OpenStreetMap Nominatim plus registered verified pharmacy localities."""
    q_clean = query.strip()
    if len(q_clean) < 2:
        return []

    results: List[dict[str, Any]] = []
    seen_keys: set[str] = set()

    # 1. Live place/PIN geocoding via OpenStreetMap Nominatim
    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(
                "https://nominatim.openstreetmap.org/search",
                params={
                    "format": "jsonv2",
                    "q": q_clean,
                    "limit": "8",
                    "addressdetails": "1",
                },
            )
            if resp.status_code == 200:
                for row in resp.json():
                    lat = float(row["lat"])
                    lng = float(row["lon"])
                    addr = row.get("address") or {}
                    city = (
                        addr.get("city")
                        or addr.get("town")
                        or addr.get("village")
                        or addr.get("suburb")
                        or row.get("name")
                        or q_clean
                    )
                    label = row.get("display_name") or city
                    key = f"{round(lat, 3)}:{round(lng, 3)}"
                    if key not in seen_keys:
                        seen_keys.add(key)
                        results.append({
                            "label": label,
                            "city": city,
                            "state": addr.get("state"),
                            "postal_code": addr.get("postcode"),
                            "lat": round(lat, 6),
                            "lng": round(lng, 6),
                            "source": "nominatim",
                        })
    except Exception as exc:
        logger.debug("Place search unavailable: %s", exc)

    # 2. Also include matching verified pharmacy locations in local DB (helps offline / fast city match)
    q_low = q_clean.lower()
    pharmacies = (
        db.query(PharmacyProfile)
        .options(joinedload(PharmacyProfile.location))
        .filter(
            PharmacyProfile.deleted_at.is_(None),
            PharmacyProfile.verification_status == PharmacyVerificationStatus.APPROVED,
        )
        .all()
    )
    for ph in pharmacies:
        loc = ph.location
        if not loc:
            continue
        haystack = f"{loc.address_line_1} {loc.city} {loc.state} {loc.postal_code}".lower()
        if q_low in haystack:
            key = f"{round(loc.latitude, 3)}:{round(loc.longitude, 3)}"
            if key not in seen_keys:
                seen_keys.add(key)
                results.append({
                    "label": f"{loc.city}, {loc.state} ({loc.postal_code})",
                    "city": loc.city,
                    "state": loc.state,
                    "postal_code": loc.postal_code,
                    "lat": round(loc.latitude, 6),
                    "lng": round(loc.longitude, 6),
                    "source": "pharmacy_directory",
                })

    return results[:8]


async def calculate_route(
    *,
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    profile: str = "driving",
) -> dict[str, Any]:
    """Calculate road route distance, ETA, GeoJSON geometry, and turn-by-turn steps via OSRM."""
    osrm_profile_map = {"driving": "driving", "walking": "foot", "cycling": "bike"}
    osrm_profile = osrm_profile_map.get(profile, "driving")
    gmaps_mode = "walking" if profile == "walking" else ("bicycling" if profile == "cycling" else "driving")

    google_maps_url = (
        f"https://www.google.com/maps/dir/?api=1&origin={origin_lat},{origin_lng}"
        f"&destination={dest_lat},{dest_lng}&travelmode={gmaps_mode}"
    )
    osm_engine = "fossgis_osrm_foot" if profile == "walking" else ("fossgis_osrm_bike" if profile == "cycling" else "fossgis_osrm_car")
    openstreetmap_url = (
        f"https://www.openstreetmap.org/directions?engine={osm_engine}"
        f"&route={origin_lat}%2C{origin_lng}%3B{dest_lat}%2C{dest_lng}"
    )

    osrm_url = (
        f"https://router.project-osrm.org/route/v1/{osrm_profile}/"
        f"{origin_lng},{origin_lat};{dest_lng},{dest_lat}"
    )
    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(
                osrm_url,
                params={"overview": "full", "geometries": "geojson", "steps": "true"},
            )
            if resp.status_code == 200:
                payload = resp.json()
                routes = payload.get("routes") or []
                if routes:
                    best = routes[0]
                    coords = (best.get("geometry") or {}).get("coordinates") or []
                    legs = best.get("legs") or []
                    raw_steps = legs[0].get("steps") or [] if legs else []
                    steps = [
                        {
                            "instruction": _format_step_instruction(st),
                            "road_name": st.get("name") or "",
                            "distance_m": round(float(st.get("distance", 0.0)), 1),
                            "duration_s": round(float(st.get("duration", 0.0)), 1),
                        }
                        for st in raw_steps
                    ]
                    return {
                        "source": "osrm_live",
                        "profile": profile,
                        "distance_km": round(float(best["distance"]) / 1000.0, 2),
                        "duration_minutes": round(float(best["duration"]) / 60.0, 1),
                        "geometry": coords,
                        "steps": steps,
                        "google_maps_url": google_maps_url,
                        "openstreetmap_url": openstreetmap_url,
                    }
    except Exception as exc:
        logger.debug("OSRM routing unavailable, falling back to great-circle distance: %s", exc)

    straight_km = haversine_km(origin_lat, origin_lng, dest_lat, dest_lng)
    speed_kmh = 5.0 if profile == "walking" else (15.0 if profile == "cycling" else 28.0)
    est_mins = round((straight_km / speed_kmh) * 60.0, 1) if straight_km > 0 else 1.0
    return {
        "source": "haversine_estimate",
        "profile": profile,
        "distance_km": straight_km,
        "duration_minutes": est_mins,
        "geometry": [[origin_lng, origin_lat], [dest_lng, dest_lat]],
        "steps": [],
        "google_maps_url": google_maps_url,
        "openstreetmap_url": openstreetmap_url,
    }
