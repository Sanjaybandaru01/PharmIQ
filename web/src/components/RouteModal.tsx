"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Car, Clock, Crosshair, ExternalLink, Footprints, MapPin, Navigation, Route, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";

interface RouteStep {
  instruction: string;
  road_name: string;
  distance_m: number;
  duration_s: number;
}

interface RouteResponse {
  source: string;
  profile: string;
  distance_km: number;
  duration_minutes: number;
  geometry: [number, number][];
  steps: RouteStep[];
  google_maps_url: string;
  openstreetmap_url: string;
}

interface RouteModalProps {
  isOpen: boolean;
  onClose: () => void;
  pharmacyName: string;
  pharmacyAddress: string;
  destLat: number;
  destLng: number;
}

export function RouteModal({
  isOpen,
  onClose,
  pharmacyName,
  pharmacyAddress,
  destLat,
  destLng,
}: RouteModalProps) {
  const { location, detectingLocation, detectCurrentLocation } = useAuth();
  const [profile, setProfile] = useState<"driving" | "walking" | "cycling">("driving");
  const [route, setRoute] = useState<RouteResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen || location.lat === null || location.lng === null) {
      setRoute(null);
      return;
    }
    setLoading(true);
    apiFetch<RouteResponse>(
      `/location/route?origin_lat=${location.lat}&origin_lng=${location.lng}&dest_lat=${destLat}&dest_lng=${destLng}&profile=${profile}`,
      { skipAuth: true }
    )
      .then((res) => setRoute(res))
      .catch(() => setRoute(null))
      .finally(() => setLoading(false));
  }, [isOpen, location.lat, location.lng, destLat, destLng, profile]);

  const svgPoints = useMemo(() => {
    if (!route || !Array.isArray(route.geometry) || route.geometry.length === 0) return null;
    const coords = route.geometry;
    const lngs = coords.map((c) => c[0]);
    const lats = coords.map((c) => c[1]);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const spanLng = Math.max(maxLng - minLng, 0.002);
    const spanLat = Math.max(maxLat - minLat, 0.002);

    const project = ([lng, lat]: [number, number]) => {
      const x = 24 + ((lng - minLng) / spanLng) * 352;
      const y = 156 - ((lat - minLat) / spanLat) * 132;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    };

    const start = project(coords[0]).split(",");
    const end = project(coords[coords.length - 1]).split(",");
    return {
      polyline: coords.map(project).join(" "),
      startX: Number(start[0]),
      startY: Number(start[1]),
      endX: Number(end[0]),
      endY: Number(end[1]),
    };
  }, [route]);

  if (!isOpen) return null;

  const fallbackGoogleUrl = `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
      <div className="pharmiq-card w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#123D46]/10 pb-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#159B75]">
              <Navigation className="w-3.5 h-3.5" /> Live Pharmacy Directions
            </span>
            <h2 className="font-heading text-xl font-bold text-[#123D46] mt-0.5">{pharmacyName}</h2>
            <p className="text-xs text-[#70817E] flex items-center gap-1 mt-0.5">
              <MapPin className="w-3.5 h-3.5 text-[#159B75]" /> {pharmacyAddress}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close directions"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#70817E] hover:bg-[#F6FAF9]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {location.lat === null || location.lng === null ? (
          <div className="rounded-2xl border border-[#159B75]/25 bg-[#EAF7F2]/60 p-5 text-center space-y-3">
            <p className="text-sm font-semibold text-[#123D46]">
              Detect your current location to calculate road distance and turn-by-turn route.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => detectCurrentLocation()}
                disabled={detectingLocation}
                className="pharmiq-gradient-primary inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white"
              >
                <Crosshair className="w-4 h-4" />
                {detectingLocation ? "Detecting location..." : "Detect My Current Location"}
              </button>
              <a
                href={fallbackGoogleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-4 py-2.5 text-xs font-semibold text-[#123D46]"
              >
                Open in Google Maps <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border border-[#123D46]/10 bg-[#F6FAF9] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setProfile("driving")}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold ${
                    profile === "driving" ? "bg-[#159B75] text-white" : "text-[#172B2B]"
                  }`}
                >
                  <Car className="w-3.5 h-3.5" /> Drive
                </button>
                <button
                  type="button"
                  onClick={() => setProfile("walking")}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold ${
                    profile === "walking" ? "bg-[#159B75] text-white" : "text-[#172B2B]"
                  }`}
                >
                  <Footprints className="w-3.5 h-3.5" /> Walk
                </button>
              </div>

              <span className="text-xs text-[#70817E]">
                From: <strong className="text-[#172B2B]">{location.label}</strong>
              </span>
            </div>

            {loading ? (
              <div className="h-44 animate-pulse rounded-2xl bg-[#F6FAF9]" />
            ) : route ? (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl bg-[#F6FAF9] p-3">
                    <p className="text-[11px] text-[#70817E]">Route Distance</p>
                    <p className="font-heading text-lg font-extrabold text-[#123D46]" data-testid="route-distance">
                      {route.distance_km} km
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#F6FAF9] p-3">
                    <p className="text-[11px] text-[#70817E] flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Est. Time
                    </p>
                    <p className="font-heading text-lg font-extrabold text-[#159B75]" data-testid="route-duration">
                      {route.duration_minutes} mins
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#F6FAF9] p-3">
                    <p className="text-[11px] text-[#70817E]">Source</p>
                    <p className="font-heading text-xs font-bold text-[#123D46] mt-1">
                      {route.source === "osrm_live" ? "Live Road Route" : "Direct Distance Estimate"}
                    </p>
                  </div>
                </div>

                {svgPoints && (
                  <div className="rounded-2xl border border-[#123D46]/10 bg-[#F6FAF9] p-3">
                    <svg viewBox="0 0 400 180" className="w-full h-44" aria-label="Route path preview">
                      <polyline
                        fill="none"
                        stroke="#159B75"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={svgPoints.polyline}
                      />
                      <circle cx={svgPoints.startX} cy={svgPoints.startY} r="7" fill="#123D46" />
                      <circle cx={svgPoints.endX} cy={svgPoints.endY} r="8" fill="#D9534F" />
                    </svg>
                    <div className="flex justify-between text-[11px] text-[#70817E] px-2">
                      <span>● Your Location ({location.label})</span>
                      <span>● {pharmacyName}</span>
                    </div>
                  </div>
                )}

                {Array.isArray(route.steps) && route.steps.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="font-heading text-xs font-bold uppercase tracking-wide text-[#70817E] flex items-center gap-1.5">
                      <Route className="w-3.5 h-3.5 text-[#159B75]" /> Turn-by-Turn Directions
                    </h3>
                    <div className="max-h-48 overflow-y-auto divide-y divide-[#123D46]/8 rounded-xl border border-[#123D46]/10">
                      {route.steps.map((st, i) => (
                        <div key={i} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                          <span className="font-medium text-[#172B2B]">
                            {i + 1}. {st.instruction}
                          </span>
                          <span className="text-[#70817E] shrink-0 ml-3">{Math.round(st.distance_m)} m</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2.5 pt-2">
                  <a
                    href={route.google_maps_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pharmiq-gradient-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white"
                  >
                    Open in Google Maps <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href={route.openstreetmap_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-4 py-2.5 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9]"
                  >
                    Open in OpenStreetMap <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[#70817E]">Unable to compute route right now.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
