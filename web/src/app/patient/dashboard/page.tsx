"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, FileText, FileUp, MapPin, Navigation, Search, Store, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SkeletonCard } from "@/components/ui/SkeletonCard";

const RouteModal = dynamic(
  () => import("@/components/RouteModal").then((m) => m.RouteModal),
  { ssr: false }
);

export default function PatientDashboardPage() {
  const { user, location, openLocationSelector } = useAuth();
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [recentRx, setRecentRx] = useState<any[]>([]);
  const [nearby, setNearby] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [routeTarget, setRouteTarget] = useState<any | null>(null);
  const [uploadChoiceOpen, setUploadChoiceOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs =
      location.lat !== null && location.lng !== null
        ? `?lat=${location.lat}&lng=${location.lng}`
        : "";
    const rxReq =
      user && user.role === "PATIENT"
        ? apiFetch<{ items: any[] }>("/prescriptions?page_size=4").catch(() => ({ items: [] }))
        : Promise.resolve({ items: [] });

    Promise.all([
      rxReq,
      apiFetch<{ items: any[] }>(`/pharmacies/nearby${qs}`, {
        skipAuth: true,
      }).catch(() => ({ items: [] })),
    ])
      .then(([rx, ph]) => {
        if (cancelled) return;
        setRecentRx(rx.items || []);
        setNearby(ph.items || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [location, user?.id, user?.role]);

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const target = searchQuery.trim()
      ? `/patient/medicines?q=${encodeURIComponent(searchQuery.trim())}`
      : "/patient/medicines";
    router.push(target);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
      {/* Welcome + Two Entry Workflows */}
      <div className="pharmiq-gradient-hero rounded-2xl p-6 sm:p-8 text-white space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#9CE8D7]">
              <span className="inline-flex items-center gap-1.5" data-testid="patient-selected-location">
                <MapPin className="w-3.5 h-3.5" />{" "}
                {location.lat !== null
                  ? location.selected_address || location.label
                  : "Select your search location in the top bar"}
              </span>
              {location.lat === null && openLocationSelector && (
                <button
                  type="button"
                  onClick={openLocationSelector}
                  className="underline text-white hover:text-[#EAF7F2]"
                >
                  Change Location
                </button>
              )}
            </div>
            <h1 className="font-heading text-2xl sm:text-3xl font-extrabold">
              Welcome, {user?.full_name || "Patient"}
            </h1>
            <p className="text-sm text-[#EAF7F2]/85">
              Upload a prescription or search medicines manually to compare verified prices nearby.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setUploadChoiceOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#123D46] shadow-md hover:bg-[#EAF7F2] transition shrink-0"
          >
            <FileUp className="w-4 h-4 text-[#159B75]" />
            Upload Prescription
          </button>
        </div>

        {/* Option B: Prominent Manual Medicine Search */}
        <form
          onSubmit={handleManualSearch}
          className="flex flex-col sm:flex-row gap-2 rounded-2xl bg-white p-2 shadow-lg"
        >
          <div className="flex flex-1 items-center gap-2.5 px-3 py-2">
            <Search className="w-5 h-5 text-[#70817E] shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search medicine name, brand or composition..."
              className="w-full text-sm text-[#172B2B] placeholder-[#70817E] outline-none"
            />
          </div>
          <button
            type="submit"
            className="pharmiq-gradient-primary rounded-xl px-5 py-2.5 text-sm font-semibold text-white shrink-0"
          >
            Search Medicines
          </button>
        </form>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Recent Prescriptions */}
        <div className="lg:col-span-6 pharmiq-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-lg font-bold text-[#123D46] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#159B75]" /> Recent Prescriptions
            </h2>
            <Link href="/patient/prescriptions" className="text-xs font-semibold text-[#159B75] hover:underline">
              Upload New →
            </Link>
          </div>
          {loading && recentRx.length === 0 ? (
            <SkeletonCard rows={3} />
          ) : recentRx.length === 0 ? (
            <p className="text-sm text-[#70817E]">No prescriptions uploaded yet.</p>
          ) : (
            <div className="space-y-3">
              {recentRx.map((rx) => (
                <Link
                  key={rx.id}
                  href="/patient/prescriptions"
                  className="block rounded-xl border border-[#123D46]/8 bg-[#F6FAF9] p-4 hover:border-[#159B75]/40 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-[#172B2B] truncate">{rx.original_filename}</span>
                    <StatusBadge label={rx.status} />
                  </div>
                  <p className="text-xs text-[#70817E] mt-1">
                    {rx.items?.length || 0} extracted medicine(s)
                  </p>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Nearby Verified Pharmacies */}
        <div className="lg:col-span-6 pharmiq-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-lg font-bold text-[#123D46] flex items-center gap-2">
              <Store className="w-4 h-4 text-[#159B75]" /> Nearby Verified Pharmacies
            </h2>
            <Link href="/patient/medicines" className="text-xs font-semibold text-[#159B75] hover:underline">
              Compare Prices →
            </Link>
          </div>
          {loading && nearby.length === 0 ? (
            <SkeletonCard rows={3} />
          ) : nearby.length === 0 ? (
            <p className="text-sm text-[#70817E]">No nearby pharmacy availability found.</p>
          ) : (
            <div className="space-y-3">
              {nearby.map((ph) => (
                <div key={ph.id} className="rounded-xl border border-[#123D46]/8 bg-[#F6FAF9] p-4 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-sm text-[#172B2B]">{ph.name}</p>
                    <span className="text-xs font-bold text-[#159B75]">
                      {ph.distance_km !== null ? `${ph.distance_km} km` : ph.city}
                    </span>
                  </div>
                  <p className="text-xs text-[#70817E]">{ph.address}</p>
                  <div className="flex items-center justify-between pt-1">
                    <StatusBadge label={ph.stock_freshness} />
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#70817E]">{ph.available_medicine_count} in stock</span>
                      <button
                        type="button"
                        onClick={() => setRouteTarget(ph)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#123D46]/15 bg-white px-2.5 py-1 text-xs font-semibold text-[#123D46] hover:border-[#159B75]"
                      >
                        <Navigation className="w-3 h-3 text-[#159B75]" /> Route
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {routeTarget && (
        <RouteModal
          isOpen={Boolean(routeTarget)}
          onClose={() => setRouteTarget(null)}
          pharmacyName={routeTarget.name}
          pharmacyAddress={routeTarget.address}
          destLat={routeTarget.latitude}
          destLng={routeTarget.longitude}
        />
      )}

      {uploadChoiceOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          data-testid="upload-choice-modal"
        >
          <div className="pharmiq-card w-full max-w-md bg-white p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
              <div>
                <h2 className="font-heading text-lg font-bold text-[#123D46]">Upload Prescription</h2>
                <p className="text-xs text-[#70817E]">
                  Choose how you want to add your prescription for AI medicine extraction.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close upload options"
                onClick={() => setUploadChoiceOpen(false)}
                className="rounded-xl p-1.5 text-[#70817E] hover:bg-[#F6FAF9]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid gap-3">
              <Link
                href="/patient/prescriptions?mode=camera"
                onClick={() => setUploadChoiceOpen(false)}
                className="rounded-2xl border border-[#159B75]/30 bg-[#EAF7F2]/60 p-4 flex items-center gap-3.5 hover:border-[#159B75] hover:bg-[#EAF7F2] transition"
              >
                <div className="w-11 h-11 rounded-xl bg-[#159B75] text-white flex items-center justify-center shrink-0">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-heading text-sm font-bold text-[#123D46]">Take Photo</p>
                  <p className="text-xs text-[#70817E]">
                    Open your camera to capture, retake if needed, and confirm a prescription photo.
                  </p>
                </div>
              </Link>

              <Link
                href="/patient/prescriptions?mode=file"
                onClick={() => setUploadChoiceOpen(false)}
                className="rounded-2xl border border-[#123D46]/15 bg-[#F6FAF9] p-4 flex items-center gap-3.5 hover:border-[#159B75] hover:bg-white transition"
              >
                <div className="w-11 h-11 rounded-xl bg-[#123D46] text-white flex items-center justify-center shrink-0">
                  <FileUp className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-heading text-sm font-bold text-[#123D46]">Upload Existing File</p>
                  <p className="text-xs text-[#70817E]">
                    Select a JPG, JPEG, PNG image or PDF prescription document from your device.
                  </p>
                </div>
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
