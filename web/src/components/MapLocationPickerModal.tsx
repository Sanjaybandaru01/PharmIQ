"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  Loader2,
  MapPin,
  Minus,
  Move,
  Plus,
  Search,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";

export interface PickedMapLocation {
  lat: number;
  lng: number;
  address: string;
  city: string;
  state?: string | null;
  postal_code?: string | null;
  source: "map" | "gps" | "search";
}

interface MapLocationPickerModalProps {
  isOpen: boolean;
  title?: string;
  confirmLabel?: string;
  initialLat?: number | null;
  initialLng?: number | null;
  initialAddress?: string | null;
  onConfirm: (loc: PickedMapLocation) => void;
  onClose: () => void;
}

const TILE_SIZE = 256;
const MAP_WIDTH = 560;
const MAP_HEIGHT = 320;
const DEFAULT_CENTER = { lat: 20.5937, lng: 78.9629 };

function latLngToWorldPixel(lat: number, lng: number, zoom: number) {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldPixelToLatLng(px: number, py: number, zoom: number) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (px / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * py) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: Number(Math.max(-85, Math.min(85, lat)).toFixed(6)),
    lng: Number((((lng + 180) % 360 + 360) % 360 - 180).toFixed(6)),
  };
}

export function MapLocationPickerModal({
  isOpen,
  title = "Choose Location on Map",
  confirmLabel = "Confirm Location",
  initialLat,
  initialLng,
  initialAddress,
  onConfirm,
  onClose,
}: MapLocationPickerModalProps) {
  const hasInitial = initialLat != null && initialLng != null;
  const [center, setCenter] = useState<{ lat: number; lng: number }>(
    hasInitial ? { lat: initialLat!, lng: initialLng! } : DEFAULT_CENTER
  );
  const centerRef = useRef<{ lat: number; lng: number }>(
    hasInitial ? { lat: initialLat!, lng: initialLng! } : DEFAULT_CENTER
  );
  const [zoom, setZoom] = useState<number>(hasInitial ? 14 : 5);
  const [marker, setMarker] = useState<{ lat: number; lng: number } | null>(
    hasInitial ? { lat: initialLat!, lng: initialLng! } : null
  );
  const [currentGpsCoords, setCurrentGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [address, setAddress] = useState<string>(initialAddress || "");
  const [city, setCity] = useState<string>("");
  const [stateName, setStateName] = useState<string | null>(null);
  const [postalCode, setPostalCode] = useState<string | null>(null);
  const [source, setSource] = useState<"map" | "gps" | "search">("map");

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<
    { label: string; city: string; state?: string | null; postal_code?: string | null; lat: number; lng: number }[]
  >([]);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [autoGpsNotice, setAutoGpsNotice] = useState<string | null>(null);
  const [draggingMarker, setDraggingMarker] = useState(false);

  const mapBoxRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef<{ dragging: boolean; startX: number; startY: number; moved: boolean } | null>(null);
  const markerDragRef = useRef<{ active: boolean; moved: boolean }>({ active: false, moved: false });
  const markerRef = useRef<{ lat: number; lng: number } | null>(marker);

  useEffect(() => {
    centerRef.current = center;
  }, [center]);

  useEffect(() => {
    markerRef.current = marker;
  }, [marker]);

  const reverseLookup = useCallback(async (lat: number, lng: number, nextSource: "map" | "gps") => {
    setResolvingAddress(true);
    setSource(nextSource);
    try {
      const res = await apiFetch<{
        city?: string;
        state?: string | null;
        postal_code?: string | null;
        label?: string;
        formatted_address?: string;
      }>(`/location/current?lat=${lat}&lng=${lng}`, { skipAuth: true });
      const resolvedAddr = res.formatted_address || res.label || res.city || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      setAddress(resolvedAddr);
      setCity(res.city || res.label || resolvedAddr);
      setStateName(res.state ?? null);
      setPostalCode(res.postal_code ?? null);
    } catch {
      const fallback = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      setAddress(fallback);
      setCity(fallback);
    } finally {
      setResolvingAddress(false);
    }
  }, []);

  // Initialize modal state & attempt non-blocking GPS centering when opened
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const validInit = initialLat != null && initialLng != null;
    const initCenter = validInit ? { lat: initialLat!, lng: initialLng! } : DEFAULT_CENTER;
    centerRef.current = initCenter;
    setCenter(initCenter);
    setZoom(validInit ? 14 : 5);
    setMarker(validInit ? { lat: initialLat!, lng: initialLng! } : null);
    setAddress(initialAddress || "");
    setGpsError(null);
    setAutoGpsNotice(null);
    setSearchNotice(null);
    setSearchResults([]);

    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          setCurrentGpsCoords({ lat, lng });
          // Center around GPS when no saved coordinates exist yet
          if (!validInit) {
            centerRef.current = { lat, lng };
            setCenter({ lat, lng });
            setMarker({ lat, lng });
            setZoom(14);
            reverseLookup(lat, lng, "gps");
          }
        },
        () => {
          if (cancelled) return;
          if (!validInit) {
            setAutoGpsNotice("GPS location unavailable or permission not granted. Search a locality or tap anywhere on the map.");
          }
        },
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
      );
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, initialLat, initialLng, initialAddress, reverseLookup]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchNotice("Enter at least 2 characters (city, town, colony, landmark, or PIN code).");
      return;
    }
    setSearching(true);
    setSearchNotice(null);
    try {
      const res = await apiFetch<{
        items: { label: string; city: string; state?: string | null; postal_code?: string | null; lat: number; lng: number }[];
      }>(`/location/geocode?q=${encodeURIComponent(q)}`, { skipAuth: true });
      const items = res.items || [];
      setSearchResults(items);
      if (items.length === 0) {
        setSearchNotice(`No locations found for "${q}". Try another city, locality, or tap anywhere on the map.`);
      }
    } catch {
      setSearchResults([]);
      setSearchNotice("Location search failed. Check connection or tap anywhere on the map.");
    } finally {
      setSearching(false);
    }
  };

  const handleUseCurrentLocation = async () => {
    setGpsError(null);
    setAutoGpsNotice(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsError("GPS is not supported by your browser. Search or click the map to choose a location.");
      return;
    }
    setDetectingGps(true);
    try {
      const coords = await new Promise<GeolocationCoordinates>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve(pos.coords),
          (err) => reject(err),
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
        );
      });
      const lat = Number(coords.latitude.toFixed(6));
      const lng = Number(coords.longitude.toFixed(6));
      setCurrentGpsCoords({ lat, lng });
      centerRef.current = { lat, lng };
      setCenter({ lat, lng });
      setMarker({ lat, lng });
      setZoom(15);
      await reverseLookup(lat, lng, "gps");
    } catch (err: any) {
      const msg =
        err?.code === 1
          ? "Location permission denied. You can still search an address or tap anywhere on the map."
          : "GPS location unavailable. You can still search an address or tap anywhere on the map.";
      setGpsError(msg);
    } finally {
      setDetectingGps(false);
    }
  };

  const tiles = useMemo(() => {
    const centerPx = latLngToWorldPixel(center.lat, center.lng, zoom);
    const leftPx = centerPx.x - MAP_WIDTH / 2;
    const topPx = centerPx.y - MAP_HEIGHT / 2;
    const startTileX = Math.floor(leftPx / TILE_SIZE);
    const endTileX = Math.floor((leftPx + MAP_WIDTH) / TILE_SIZE);
    const startTileY = Math.floor(topPx / TILE_SIZE);
    const endTileY = Math.floor((topPx + MAP_HEIGHT) / TILE_SIZE);
    const maxTile = Math.pow(2, zoom);

    const out: { key: string; url: string; left: number; top: number }[] = [];
    for (let tx = startTileX; tx <= endTileX; tx++) {
      for (let ty = startTileY; ty <= endTileY; ty++) {
        if (ty < 0 || ty >= maxTile) continue;
        const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
        out.push({
          key: `${zoom}-${wrappedX}-${ty}`,
          url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`,
          left: tx * TILE_SIZE - leftPx,
          top: ty * TILE_SIZE - topPx,
        });
      }
    }
    return { items: out, leftPx, topPx };
  }, [center, zoom]);

  const toViewportPos = useCallback(
    (coords: { lat: number; lng: number } | null) => {
      if (!coords) return null;
      const px = latLngToWorldPixel(coords.lat, coords.lng, zoom);
      return {
        left: px.x - tiles.leftPx,
        top: px.y - tiles.topPx,
      };
    },
    [zoom, tiles]
  );

  const markerViewportPos = useMemo(() => toViewportPos(marker), [marker, toViewportPos]);
  const currentGpsViewportPos = useMemo(() => toViewportPos(currentGpsCoords), [currentGpsCoords, toViewportPos]);

  const pointerClientToLatLng = (clientX: number, clientY: number) => {
    const rect = mapBoxRef.current?.getBoundingClientRect();
    const relX = rect && rect.width > 0 ? ((clientX - rect.left) / rect.width) * MAP_WIDTH : MAP_WIDTH / 2;
    const relY = rect && rect.height > 0 ? ((clientY - rect.top) / rect.height) * MAP_HEIGHT : MAP_HEIGHT / 2;
    const centerPx = latLngToWorldPixel(centerRef.current.lat, centerRef.current.lng, zoom);
    const leftPx = centerPx.x - MAP_WIDTH / 2;
    const topPx = centerPx.y - MAP_HEIGHT / 2;
    return worldPixelToLatLng(leftPx + relX, topPx + relY, zoom);
  };

  const handleMapClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragState.current?.moved || markerDragRef.current.moved) {
      markerDragRef.current.moved = false;
      return;
    }
    const picked = pointerClientToLatLng(e.clientX, e.clientY);
    setMarker(picked);
    reverseLookup(picked.lat, picked.lng, "map");
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs" data-testid="map-picker-modal">
      <div className="pharmiq-card w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white p-5 sm:p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
          <div>
            <h2 className="font-heading text-lg font-bold text-[#123D46]">{title}</h2>
            <p className="text-xs text-[#70817E]">
              Drag the map to pan freely, zoom in/out, tap or drag the pin, or search cities, towns, colonies, streets, landmarks, or PIN codes.
            </p>
          </div>
          <button
            type="button"
            aria-label="Cancel map picker"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#70817E] hover:bg-[#F6FAF9]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Location Search Bar at Top */}
        <div className="space-y-1.5">
          <form onSubmit={handleSearch} className="flex gap-1.5">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search city, area, locality, or address..."
              className="flex-1 rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs outline-none focus:border-[#159B75]"
            />
            <button
              type="submit"
              disabled={searching}
              className="rounded-xl bg-[#123D46] px-4 py-2 text-xs font-semibold text-white inline-flex items-center gap-1 disabled:opacity-60"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Find
            </button>
          </form>
        </div>

        {(gpsError || autoGpsNotice || searchNotice) && (
          <div className="rounded-xl border border-[#E6A23C]/50 bg-[#FEF6E7] px-3.5 py-2 text-xs text-[#B87A14]">
            {gpsError || searchNotice || autoGpsNotice}
          </div>
        )}

        {searchResults.length > 0 && (
          <div className="max-h-40 overflow-y-auto rounded-xl border border-[#123D46]/10 divide-y divide-[#123D46]/8 bg-[#F6FAF9]">
            {searchResults.map((res, idx) => (
              <button
                key={`${res.lat}-${res.lng}-${idx}`}
                type="button"
                onClick={() => {
                  const next = { lat: res.lat, lng: res.lng };
                  centerRef.current = next;
                  setCenter(next);
                  setMarker(next);
                  setZoom(14);
                  setAddress(res.label);
                  setCity(res.city || res.label);
                  setStateName(res.state ?? null);
                  setPostalCode(res.postal_code ?? null);
                  setSource("search");
                  setSearchResults([]);
                  setSearchNotice(null);
                }}
                className="w-full text-left px-3 py-2 text-xs hover:bg-[#EAF7F2]"
              >
                <span className="font-bold text-[#123D46]">{res.city}</span>
                <span className="text-[#70817E] ml-2">{res.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Interactive Pan/Zoom/Marker Map Canvas */}
        <div className="relative rounded-2xl overflow-hidden border border-[#123D46]/15 bg-[#EAF2EF] select-none touch-none">
          <div
            ref={mapBoxRef}
            role="application"
            aria-label="Interactive location map"
            onClick={handleMapClick}
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) => (e.deltaY < 0 ? Math.min(18, z + 1) : Math.max(3, z - 1)));
            }}
            onPointerDown={(e) => {
              dragState.current = { dragging: true, startX: e.clientX, startY: e.clientY, moved: false };
            }}
            onPointerMove={(e) => {
              if (markerDragRef.current.active) {
                markerDragRef.current.moved = true;
                const nextPos = pointerClientToLatLng(e.clientX, e.clientY);
                setMarker(nextPos);
                return;
              }
              if (!dragState.current?.dragging) return;
              const dx = e.clientX - dragState.current.startX;
              const dy = e.clientY - dragState.current.startY;
              if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                dragState.current.moved = true;
                dragState.current.startX = e.clientX;
                dragState.current.startY = e.clientY;
                const cPx = latLngToWorldPixel(centerRef.current.lat, centerRef.current.lng, zoom);
                const nextCenter = worldPixelToLatLng(cPx.x - dx, cPx.y - dy, zoom);
                centerRef.current = nextCenter;
                setCenter(nextCenter);
              }
            }}
            onPointerUp={() => {
              if (markerDragRef.current.active) {
                markerDragRef.current.active = false;
                setDraggingMarker(false);
                if (markerRef.current) {
                  reverseLookup(markerRef.current.lat, markerRef.current.lng, "map");
                }
              }
              if (dragState.current) dragState.current.dragging = false;
            }}
            onPointerCancel={() => {
              markerDragRef.current.active = false;
              setDraggingMarker(false);
              if (dragState.current) dragState.current.dragging = false;
            }}
            className="relative w-full h-72 cursor-crosshair overflow-hidden"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(18,61,70,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(18,61,70,0.06) 1px, transparent 1px)",
              backgroundSize: "32px 32px",
            }}
          >
            {tiles.items.map((t) => (
              <img
                key={t.key}
                src={t.url}
                alt=""
                draggable={false}
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = "none";
                }}
                className="absolute pointer-events-none max-w-none"
                style={{
                  left: `${(t.left / MAP_WIDTH) * 100}%`,
                  top: `${(t.top / MAP_HEIGHT) * 100}%`,
                  width: `${(TILE_SIZE / MAP_WIDTH) * 100}%`,
                  height: `${(TILE_SIZE / MAP_HEIGHT) * 100}%`,
                }}
              />
            ))}

            {/* Current GPS Location Blue Marker */}
            {currentGpsViewportPos && (
              <div
                data-testid="map-current-gps-marker"
                title="Your current GPS location"
                className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10"
                style={{
                  left: `${(currentGpsViewportPos.left / MAP_WIDTH) * 100}%`,
                  top: `${(currentGpsViewportPos.top / MAP_HEIGHT) * 100}%`,
                }}
              >
                <div className="w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-md ring-4 ring-blue-500/30" />
              </div>
            )}

            {/* Movable Selection Pin */}
            {markerViewportPos && (
              <div
                data-testid="map-marker-pin"
                title="Drag pin or tap elsewhere to move"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  markerDragRef.current = { active: true, moved: false };
                  setDraggingMarker(true);
                }}
                className={`absolute -translate-x-1/2 -translate-y-full z-20 cursor-grab active:cursor-grabbing ${
                  draggingMarker ? "scale-110" : ""
                } transition-transform`}
                style={{
                  left: `${(markerViewportPos.left / MAP_WIDTH) * 100}%`,
                  top: `${(markerViewportPos.top / MAP_HEIGHT) * 100}%`,
                }}
              >
                <div className="rounded-full bg-[#159B75] p-2 text-white shadow-lg border-2 border-white">
                  <MapPin className="w-5 h-5" />
                </div>
              </div>
            )}
          </div>

          {/* Map Legend + Zoom Controls */}
          <div className="absolute top-3 left-3 rounded-lg bg-white/90 px-2.5 py-1 text-[10px] font-semibold text-[#123D46] shadow flex items-center gap-1.5 z-20">
            <Move className="w-3 h-3 text-[#159B75]" />
            <span>Drag map or pin • Scroll/± to zoom</span>
          </div>
          <div className="absolute top-3 right-3 flex flex-col gap-1 z-20">
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(18, z + 1))}
              className="rounded-lg bg-white p-2 shadow border border-[#123D46]/15 text-[#123D46] hover:bg-[#EAF7F2]"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(3, z - 1))}
              className="rounded-lg bg-white p-2 shadow border border-[#123D46]/15 text-[#123D46] hover:bg-[#EAF7F2]"
            >
              <Minus className="w-4 h-4" />
            </button>
          </div>
          <span className="absolute bottom-2 right-3 rounded bg-white/85 px-2 py-0.5 text-[10px] text-[#70817E]">
            Zoom {zoom} • © OpenStreetMap
          </span>
        </div>

        {/* Selected Address & Coordinates Readout */}
        <div className="rounded-xl bg-[#F6FAF9] border border-[#123D46]/10 p-3.5 text-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#123D46]">Selected Location</span>
            {resolvingAddress && <span className="text-[#159B75]">Resolving address...</span>}
          </div>
          {marker ? (
            <>
              <p className="font-medium text-[#172B2B]" data-testid="map-selected-address">
                {address || `${marker.lat.toFixed(5)}, ${marker.lng.toFixed(5)}`}
              </p>
              <p className="font-mono text-[11px] text-[#70817E]" data-testid="map-selected-coords">
                Coordinates: {marker.lat.toFixed(6)}, {marker.lng.toFixed(6)}
              </p>
            </>
          ) : (
            <p className="text-[#70817E]">
              No pin placed yet. Tap the map, search an address, or click Use Current Location.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#123D46]/10">
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={detectingGps}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#EAF7F2] px-3.5 py-2 text-xs font-bold text-[#159B75] hover:bg-[#D7F0E6]"
          >
            {detectingGps ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Crosshair className="w-3.5 h-3.5" />}
            Use Current Location
          </button>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#123D46]/15 bg-white px-4 py-2 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!marker}
              onClick={() => {
                if (!marker) return;
                onConfirm({
                  lat: marker.lat,
                  lng: marker.lng,
                  address: address || `${marker.lat.toFixed(5)}, ${marker.lng.toFixed(5)}`,
                  city: city || address || `${marker.lat.toFixed(4)}, ${marker.lng.toFixed(4)}`,
                  state: stateName,
                  postal_code: postalCode,
                  source,
                });
              }}
              className="pharmiq-gradient-primary rounded-xl px-5 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
