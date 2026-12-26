"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Crosshair, FileCheck2, Map as MapIcon, MapPin } from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";
import { MapLocationPickerModal } from "@/components/MapLocationPickerModal";

export default function PharmacyRegisterPage() {
  const { showToast } = useToast();
  const router = useRouter();

  const [form, setForm] = useState({
    name: "",
    owner_name: "",
    contact_number: "",
    email: "",
    address_line_1: "",
    city: "",
    state: "",
    postal_code: "",
    latitude: "",
    longitude: "",
    licence_number: "",
    business_registration_number: "",
    description: "",
  });
  const [licenceDoc, setLicenceDoc] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  const handleUseCurrentGps = async () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      showToast("GPS unavailable", "Browser geolocation is not supported here.", "warning");
      return;
    }
    setDetectingGps(true);
    try {
      const coords = await new Promise<GeolocationCoordinates>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve(pos.coords),
          (err) => reject(err),
          { enableHighAccuracy: true, timeout: 8000 }
        );
      });
      const res = await apiFetch<{
        lat: number;
        lng: number;
        city?: string;
        state?: string;
        postal_code?: string;
        formatted_address?: string;
      }>(`/location/current?lat=${coords.latitude}&lng=${coords.longitude}`, { skipAuth: true });
      setForm((prev) => ({
        ...prev,
        latitude: String(res.lat ?? coords.latitude.toFixed(6)),
        longitude: String(res.lng ?? coords.longitude.toFixed(6)),
        city: res.city || prev.city,
        state: res.state || prev.state,
        postal_code: res.postal_code || prev.postal_code,
        address_line_1: prev.address_line_1 || res.formatted_address || "",
      }));
      showToast("Location detected", "GPS coordinates and address details populated.", "success");
    } catch {
      showToast("Location detection failed", "Allow location permission or look up from address.", "error");
    } finally {
      setDetectingGps(false);
    }
  };

  const handleLookupFromAddress = async () => {
    const q = [form.address_line_1, form.city, form.state, form.postal_code].filter(Boolean).join(", ");
    if (q.length < 3) {
      showToast("Enter address", "Provide street, city, or postal code first.", "warning");
      return;
    }
    try {
      const res = await apiFetch<{ items: { lat: number; lng: number; city?: string; state?: string; postal_code?: string }[] }>(
        `/location/geocode?q=${encodeURIComponent(q)}`,
        { skipAuth: true }
      );
      if (res.items && res.items.length > 0) {
        const hit = res.items[0];
        setForm((prev) => ({
          ...prev,
          latitude: String(hit.lat),
          longitude: String(hit.lng),
          city: prev.city || hit.city || "",
          state: prev.state || hit.state || "",
          postal_code: prev.postal_code || hit.postal_code || "",
        }));
        showToast("Coordinates found", `Matched (${hit.lat}, ${hit.lng})`, "success");
      } else {
        showToast("No match", "Could not find coordinates for that address.", "warning");
      }
    } catch {
      showToast("Lookup failed", "Unable to geocode address right now.", "error");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      if (licenceDoc) fd.append("licence_document", licenceDoc);

      const res = await apiFetch<{ message: string }>("/pharmacy/register", {
        method: "POST",
        body: fd,
      });
      showToast("Registration Submitted", res.message, "success");
      router.push("/pharmacy/dashboard");
    } catch (err) {
      showToast("Registration failed", err instanceof ApiError ? err.message : "Error submitting registration", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <div className="pharmiq-card p-7 sm:p-9 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#EAF7F2] text-[#159B75] flex items-center justify-center">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-heading text-2xl font-extrabold text-[#123D46]">Register Your Pharmacy</h1>
            <p className="text-xs text-[#70817E]">
              Registration remains pending until manual admin review of your retail drug licence.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold mb-1">Pharmacy Name</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Owner / Responsible Pharmacist</label>
              <input
                required
                value={form.owner_name}
                onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Contact Number</label>
              <input
                required
                value={form.contact_number}
                onChange={(e) => setForm({ ...form, contact_number: e.target.value })}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Business Email</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Street Address</label>
            <input
              required
              value={form.address_line_1}
              onChange={(e) => setForm({ ...form, address_line_1: e.target.value })}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold mb-1">City</label>
              <input
                required
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">State</label>
              <input
                required
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Postal Code</label>
              <input
                required
                value={form.postal_code}
                onChange={(e) => setForm({ ...form, postal_code: e.target.value })}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#123D46]">Pharmacy GPS Coordinates</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleUseCurrentGps}
                  disabled={detectingGps}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#EAF7F2] px-3 py-1.5 text-xs font-semibold text-[#159B75] hover:bg-[#D7F0E6]"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {detectingGps ? "Detecting GPS..." : "Use Current GPS Location"}
                </button>
                <button
                  type="button"
                  onClick={() => setMapOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-3 py-1.5 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9]"
                >
                  <MapIcon className="w-3.5 h-3.5 text-[#159B75]" />
                  Choose Business Location on Map
                </button>
                <button
                  type="button"
                  onClick={handleLookupFromAddress}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-3 py-1.5 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9]"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#159B75]" />
                  Find Coordinates from Address
                </button>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold mb-1">Latitude (GPS)</label>
                <input
                  required
                  type="number"
                  step="any"
                  value={form.latitude}
                  onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                  placeholder="e.g. 17.3850"
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Longitude (GPS)</label>
                <input
                  required
                  type="number"
                  step="any"
                  value={form.longitude}
                  onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                  placeholder="e.g. 78.4867"
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
                />
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold mb-1">Pharmacy Drug Licence Number</label>
              <input
                required
                value={form.licence_number}
                onChange={(e) => setForm({ ...form, licence_number: e.target.value })}
                placeholder="KA-BLR-2026-XXXX"
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Business Reg. / GSTIN (Optional)</label>
              <input
                value={form.business_registration_number}
                onChange={(e) => setForm({ ...form, business_registration_number: e.target.value })}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Upload Licence Document (PDF / Image)</label>
            <input
              type="file"
              accept=".pdf,image/*"
              onChange={(e) => setLicenceDoc(e.target.files?.[0] || null)}
              className="w-full rounded-xl border border-dashed border-[#123D46]/25 bg-[#F6FAF9] p-3 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full pharmiq-gradient-primary rounded-xl py-3 text-sm font-bold text-white inline-flex items-center justify-center gap-2"
          >
            <FileCheck2 className="w-4 h-4" />
            {submitting ? "Submitting..." : "Submit Pharmacy for Admin Verification"}
          </button>
        </form>
      </div>

      <MapLocationPickerModal
        isOpen={mapOpen}
        title="Choose Business Location on Map"
        confirmLabel="Confirm Business Location"
        initialLat={form.latitude !== "" ? Number(form.latitude) : null}
        initialLng={form.longitude !== "" ? Number(form.longitude) : null}
        initialAddress={form.address_line_1}
        onClose={() => setMapOpen(false)}
        onConfirm={(picked) => {
          setForm((prev) => ({
            ...prev,
            latitude: String(picked.lat),
            longitude: String(picked.lng),
            address_line_1: picked.address || prev.address_line_1,
            city: picked.city || prev.city,
            state: picked.state || prev.state,
            postal_code: picked.postal_code || prev.postal_code,
          }));
          setMapOpen(false);
        }}
      />
    </div>
  );
}
