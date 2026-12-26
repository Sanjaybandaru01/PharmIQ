"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Clock, MapPin, Navigation, Phone, Store } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SkeletonCard } from "@/components/ui/SkeletonCard";

const RouteModal = dynamic(
  () => import("@/components/RouteModal").then((m) => m.RouteModal),
  { ssr: false }
);

interface NearbyPharmacy {
  id: string;
  name: string;
  distance_km: number | null;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  contact_number: string;
  operating_hours: Record<string, string> | null;
  hours_verified: boolean;
  stock_freshness: string;
  available_medicine_count: number;
}

export default function NearbyPharmaciesPage() {
  const { location } = useAuth();
  const [pharmacies, setPharmacies] = useState<NearbyPharmacy[]>([]);
  const [loading, setLoading] = useState(true);
  const [routePharmacy, setRoutePharmacy] = useState<NearbyPharmacy | null>(null);

  useEffect(() => {
    setLoading(true);
    const qs = new URLSearchParams({ radius_km: "50" });
    if (location.lat !== null && location.lng !== null) {
      qs.set("lat", String(location.lat));
      qs.set("lng", String(location.lng));
    }
    apiFetch<{ items: NearbyPharmacy[] }>(`/pharmacies/nearby?${qs.toString()}`, { skipAuth: true })
      .then((res) => setPharmacies(res.items || []))
      .finally(() => setLoading(false));
  }, [location]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46]">
            Nearby Verified Pharmacies
          </h1>
          <p className="text-sm text-[#70817E] mt-1">
            {location.lat !== null
              ? `Showing admin-verified pharmacies near ${location.label}.`
              : "Showing all verified pharmacies. Set your search location in the top header for distance."}
          </p>
        </div>
      </div>

      {loading ? (
        <SkeletonCard rows={5} />
      ) : pharmacies.length === 0 ? (
        <div className="pharmiq-card p-8 text-center text-sm text-[#70817E]">
          No pharmacies found in this location.
        </div>
      ) : (
        <div className="space-y-4">
          {pharmacies.map((ph) => (
            <div key={ph.id} className="pharmiq-card p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-heading font-bold text-base text-[#123D46]">{ph.name}</h3>
                  <p className="text-xs text-[#70817E] flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3.5 h-3.5 text-[#159B75]" /> {ph.address}
                  </p>
                </div>
                <div className="text-right">
                  <span className="font-heading text-sm font-extrabold text-[#159B75]">
                    {ph.distance_km !== null ? `${ph.distance_km} km away` : ph.city}
                  </span>
                  <div className="mt-1">
                    <StatusBadge label={ph.stock_freshness} />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#123D46]/8 pt-3 text-xs">
                <div className="flex flex-wrap items-center gap-4 text-[#70817E]">
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5" /> {ph.contact_number}
                  </span>
                  {ph.hours_verified && ph.operating_hours && (
                    <span className="inline-flex items-center gap-1 text-[#21865A] font-medium">
                      <Clock className="w-3.5 h-3.5" /> {ph.operating_hours.mon_sat || "Verified Hours"}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 font-semibold text-[#123D46]">
                    <Store className="w-3.5 h-3.5 text-[#159B75]" /> {ph.available_medicine_count} medicines in stock
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRoutePharmacy(ph)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2 font-bold text-[#123D46] hover:bg-[#EAF7F2] hover:border-[#159B75]"
                  >
                    <Navigation className="w-3.5 h-3.5 text-[#159B75]" /> Get Directions
                  </button>
                  <Link
                    href="/patient/medicines"
                    className="pharmiq-gradient-primary rounded-xl px-4 py-2 font-bold text-white"
                  >
                    Search Medicines
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {routePharmacy && (
        <RouteModal
          isOpen={Boolean(routePharmacy)}
          onClose={() => setRoutePharmacy(null)}
          pharmacyName={routePharmacy.name}
          pharmacyAddress={routePharmacy.address}
          destLat={routePharmacy.latitude}
          destLng={routePharmacy.longitude}
        />
      )}
    </div>
  );
}
