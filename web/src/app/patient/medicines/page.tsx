"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { MapPin, Navigation, Pill, Search, ShieldCheck, Store } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonCard } from "@/components/ui/SkeletonCard";

const RouteModal = dynamic(
  () => import("@/components/RouteModal").then((m) => m.RouteModal),
  { ssr: false }
);

interface MedicineOffer {
  inventory_item_id: string;
  medicine_id: string;
  medicine_name: string;
  generic_name: string;
  active_ingredients: string[];
  strength: string;
  dosage_form: string;
  release_mechanism: string;
  brand_name: string;
  manufacturer: string | null;
  pack_size: string;
  pharmacy_id: string;
  pharmacy_name: string;
  pharmacy_address: string;
  pharmacy_lat: number;
  pharmacy_lng: number;
  price: number;
  available_quantity: number;
  stock_freshness: string;
  distance_km: number | null;
  availability_status: string;
  availability_message: string | null;
  last_confirmed_at: string;
}

function MedicineAvailabilityContent() {
  const { location } = useAuth();
  const { showToast } = useToast();
  const params = useSearchParams();

  const [query, setQuery] = useState(params.get("q") || "");
  const [debouncedQuery, setDebouncedQuery] = useState(params.get("q") || "");
  const [medicineIdsParam, setMedicineIdsParam] = useState(params.get("medicine_ids") || "");
  const [priceSort, setPriceSort] = useState<"" | "price_asc" | "price_desc">("");
  const [distanceSort, setDistanceSort] = useState<"distance_asc" | "distance_desc">("distance_asc");
  const [availabilityFilter, setAvailabilityFilter] = useState<"all" | "in_stock" | "out_of_stock">("all");

  const [offers, setOffers] = useState<MedicineOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [routeTarget, setRouteTarget] = useState<MedicineOffer | null>(null);

  const activeSort = priceSort || distanceSort;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const loadOffers = useCallback(async (overrideQuery?: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        sort_by: activeSort,
        availability: availabilityFilter,
      });
      if (location.lat !== null && location.lng !== null) {
        qs.set("lat", String(location.lat));
        qs.set("lng", String(location.lng));
      }
      const qStr = (overrideQuery !== undefined ? overrideQuery : debouncedQuery).trim();
      if (medicineIdsParam && !qStr) {
        qs.set("medicine_ids", medicineIdsParam);
      } else if (qStr) {
        qs.set("q", qStr);
      }

      const res = await apiFetch<{ items: MedicineOffer[] }>(`/medicines/search?${qs.toString()}`, {
        skipAuth: true,
      });
      setOffers(res.items);
    } catch (err) {
      showToast("Search error", err instanceof ApiError ? err.message : "Failed to load availability.", "error");
    } finally {
      setLoading(false);
    }
  }, [location, activeSort, availabilityFilter, medicineIdsParam, debouncedQuery, showToast]);

  useEffect(() => {
    loadOffers();
  }, [loadOffers]);

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setMedicineIdsParam("");
    setDebouncedQuery(query);
    loadOffers(query);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46]">
            Nearby Medicine Availability
          </h1>
          <p className="text-sm text-[#70817E] mt-1">
            {location.lat !== null
              ? `Verified brands, actual database prices, and stock freshness near ${location.label}.`
              : "Showing all verified pharmacy inventory. Detect your location to sort by distance."}
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#EAF7F2] px-3.5 py-2 text-xs font-semibold text-[#21865A]">
          <ShieldCheck className="w-4 h-4" /> Verified Catalogue & Real Pharmacy Stock
        </div>
      </div>

      {/* Prominent Manual Search + Clean Filter Section */}
      <div className="pharmiq-card p-5 space-y-4">
        <form onSubmit={handleManualSearch} className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex flex-1 items-center gap-2.5 rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2.5">
            <Search className="w-4 h-4 text-[#70817E] shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value.trim()) setMedicineIdsParam("");
              }}
              placeholder="Search medicine name, brand or composition..."
              className="w-full bg-transparent text-sm outline-none"
            />
          </div>
          <button
            type="submit"
            className="pharmiq-gradient-primary rounded-xl px-5 py-2.5 text-sm font-semibold text-white shrink-0"
          >
            Search
          </button>
        </form>

        {/* Required Filters: Price, Distance, Availability */}
        <div className="grid gap-3 sm:grid-cols-3 pt-2 border-t border-[#123D46]/8 text-xs">
          <div>
            <label className="block font-semibold text-[#70817E] mb-1">Price Filter</label>
            <select
              aria-label="Sort by price"
              value={priceSort}
              onChange={(e) => setPriceSort(e.target.value as "" | "price_asc" | "price_desc")}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 font-medium"
            >
              <option value="">Default (Use Distance)</option>
              <option value="price_asc">Lowest to Highest</option>
              <option value="price_desc">Highest to Lowest</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-[#70817E] mb-1">Distance Filter</label>
            <select
              aria-label="Sort by distance"
              value={distanceSort}
              onChange={(e) => {
                setPriceSort("");
                setDistanceSort(e.target.value as "distance_asc" | "distance_desc");
              }}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 font-medium"
            >
              <option value="distance_asc">Nearest to Farthest</option>
              <option value="distance_desc">Farthest to Nearest</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-[#70817E] mb-1">Availability</label>
            <select
              aria-label="Filter by availability"
              value={availabilityFilter}
              onChange={(e) => setAvailabilityFilter(e.target.value as "all" | "in_stock" | "out_of_stock")}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 font-medium"
            >
              <option value="all">All Pharmacies</option>
              <option value="in_stock">In Stock</option>
              <option value="out_of_stock">Out of Stock</option>
            </select>
          </div>
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <SkeletonCard rows={4} />
          <SkeletonCard rows={4} />
        </div>
      ) : offers.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No matching medicines found."
          description="No nearby pharmacy availability found for your current search or filter settings."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {offers.map((o) => {
            const unavailable = Boolean(o.availability_message) || o.available_quantity <= 0;
            return (
              <div key={o.inventory_item_id} className="pharmiq-card p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-[#159B75]">
                        <Pill className="w-3 h-3" /> {o.dosage_form} • {o.strength} • {o.release_mechanism}
                      </span>
                      <h3 className="font-heading text-lg font-bold text-[#123D46] mt-0.5">
                        {o.brand_name}
                      </h3>
                      <p className="text-xs text-[#172B2B] font-medium">{o.medicine_name}</p>
                      <p className="text-xs text-[#70817E] mt-0.5">
                        Active Ingredient: {o.active_ingredients.length ? o.active_ingredients.join(", ") : "Information not available."}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-heading text-2xl font-extrabold text-[#123D46]">
                        ₹{o.price.toFixed(2)}
                      </p>
                      <p className="text-[11px] text-[#70817E]">{o.pack_size}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <StatusBadge label={o.availability_status} />
                    <StatusBadge label={o.stock_freshness} />
                    <span className="text-[11px] text-[#70817E]">
                      Updated {new Date(o.last_confirmed_at).toLocaleDateString()}
                    </span>
                  </div>

                  {unavailable && (
                    <p className="text-xs font-semibold text-[#D9534F]">
                      Currently unavailable at this pharmacy.
                    </p>
                  )}
                </div>

                <div className="border-t border-[#123D46]/8 pt-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-bold text-[#172B2B]">{o.pharmacy_name}</p>
                    <p className="text-[#70817E] inline-flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3.5 h-3.5 text-[#159B75]" /> {o.pharmacy_address}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="rounded-xl bg-[#EAF7F2] px-3 py-1.5 font-heading font-bold text-[#159B75]">
                      {o.distance_km !== null ? `${o.distance_km} km` : "Distance N/A"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRouteTarget(o)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#123D46]/15 bg-white px-3 py-1.5 font-semibold text-[#123D46] hover:bg-[#EAF7F2] hover:border-[#159B75]"
                    >
                      <Navigation className="w-3.5 h-3.5 text-[#159B75]" /> Route
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {routeTarget && (
        <RouteModal
          isOpen={Boolean(routeTarget)}
          onClose={() => setRouteTarget(null)}
          pharmacyName={routeTarget.pharmacy_name}
          pharmacyAddress={routeTarget.pharmacy_address}
          destLat={routeTarget.pharmacy_lat}
          destLng={routeTarget.pharmacy_lng}
        />
      )}
    </div>
  );
}

export default function MedicineAvailabilityPage() {
  return (
    <Suspense fallback={<div className="p-8"><SkeletonCard rows={5} /></div>}>
      <MedicineAvailabilityContent />
    </Suspense>
  );
}
