"""Current location detection, geocoding, and road routing endpoints."""

from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.core.deps import get_client_ip
from app.db.session import get_db
from app.services.location_service import (
    calculate_route,
    resolve_current_location,
    search_locations,
)

router = APIRouter(prefix="/location", tags=["Location & Routing"])


@router.get("/current")
async def get_current_location(
    request: Request,
    lat: Optional[float] = Query(default=None, ge=-90.0, le=90.0),
    lng: Optional[float] = Query(default=None, ge=-180.0, le=180.0),
):
    """Detect current location from GPS coordinates (reverse-geocoded) or IP lookup."""
    client_ip = get_client_ip(request)
    return await resolve_current_location(lat=lat, lng=lng, client_ip=client_ip)


@router.get("/geocode")
async def geocode_places(
    q: str = Query(min_length=2, max_length=200),
    db: Session = Depends(get_db),
):
    """Search real cities, streets, or postal codes for patient/pharmacy location selection."""
    items = await search_locations(db, q)
    return {"total": len(items), "items": items}


@router.get("/route")
async def get_route(
    origin_lat: float = Query(ge=-90.0, le=90.0),
    origin_lng: float = Query(ge=-180.0, le=180.0),
    dest_lat: float = Query(ge=-90.0, le=90.0),
    dest_lng: float = Query(ge=-180.0, le=180.0),
    profile: str = Query(default="driving", pattern="^(driving|walking|cycling)$"),
):
    """Compute road route, ETA, GeoJSON path, and turn-by-turn steps to a pharmacy."""
    return await calculate_route(
        origin_lat=origin_lat,
        origin_lng=origin_lng,
        dest_lat=dest_lat,
        dest_lng=dest_lng,
        profile=profile,
    )
