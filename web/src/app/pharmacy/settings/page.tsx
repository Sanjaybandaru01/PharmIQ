"use client";

import React, { useEffect, useState } from "react";
import { MapPin, Settings } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";

export default function PharmacySettingsPage() {
  const { showToast } = useToast();
  const { pharmacyLocation, refreshPharmacyLocation, openLocationSelector } = useAuth();
  const [settings, setSettings] = useState<any>(null);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [freshnessMode, setFreshnessMode] = useState("OWNER_CONFIRMED");

  // Pharmacy-specific registered business address & coordinates
  const [addressLine1, setAddressLine1] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [businessLat, setBusinessLat] = useState<string>("");
  const [businessLng, setBusinessLng] = useState<string>("");

  useEffect(() => {
    apiFetch<any>("/pharmacy/settings")
      .then((res) => {
        setSettings(res);
        setName(res.name);
        setContact(res.contact_number);
        setFreshnessMode(res.stock_freshness_mode);
        if (res.location) {
          setAddressLine1(res.location.address_line_1 || "");
          setCity(res.location.city || "");
          setStateName(res.location.state || "");
          setPostalCode(res.location.postal_code || "");
          setBusinessLat(res.location.latitude != null ? String(res.location.latitude) : "");
          setBusinessLng(res.location.longitude != null ? String(res.location.longitude) : "");
        }
      })
      .catch(() => {});
  }, []);

  // Keep form fields synced if Owner updates Business Location via the global header selector
  useEffect(() => {
    if (!pharmacyLocation) return;
    if (pharmacyLocation.address_line_1) setAddressLine1(pharmacyLocation.address_line_1);
    if (pharmacyLocation.city) setCity(pharmacyLocation.city);
    if (pharmacyLocation.state) setStateName(pharmacyLocation.state);
    if (pharmacyLocation.postal_code) setPostalCode(pharmacyLocation.postal_code);
    if (pharmacyLocation.latitude != null) setBusinessLat(String(pharmacyLocation.latitude));
    if (pharmacyLocation.longitude != null) setBusinessLng(String(pharmacyLocation.longitude));
  }, [pharmacyLocation]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: Record<string, any> = {
        name,
        contact_number: contact,
        stock_freshness_mode: freshnessMode,
      };
      if (addressLine1.trim()) payload.address_line_1 = addressLine1.trim();
      if (city.trim()) payload.city = city.trim();
      if (stateName.trim()) payload.state = stateName.trim();
      if (postalCode.trim()) payload.postal_code = postalCode.trim();
      if (businessLat !== "" && !Number.isNaN(Number(businessLat))) {
        payload.latitude = Number(businessLat);
      }
      if (businessLng !== "" && !Number.isNaN(Number(businessLng))) {
        payload.longitude = Number(businessLng);
      }

      await apiFetch("/pharmacy/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      await refreshPharmacyLocation?.();
      showToast("Settings saved", "Pharmacy profile and business location updated.", "success");
    } catch (err) {
      showToast("Error", err instanceof ApiError ? err.message : "Could not save settings.", "error");
    }
  };

  if (!settings) {
    return <div className="p-8 text-center text-sm text-[#70817E]">Loading pharmacy settings...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[#EAF7F2] text-[#159B75] flex items-center justify-center">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h1 className="font-heading text-2xl font-extrabold text-[#123D46]">Pharmacy Profile & Business Location</h1>
          <p className="text-xs text-[#70817E]">{settings.email}</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="pharmiq-card p-6 space-y-5 text-sm">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold mb-1">Pharmacy Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Contact Number</label>
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Inventory Sync Mode</label>
          <select
            value={freshnessMode}
            onChange={(e) => setFreshnessMode(e.target.value)}
            className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
          >
            <option value="OWNER_CONFIRMED">Owner Confirmed</option>
            <option value="POS_SYNCHRONISED">POS Synchronised</option>
          </select>
        </div>

        {/* Registered Business Address & Coordinates */}
        <div className="border-t border-[#123D46]/10 pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-heading text-base font-bold text-[#123D46] flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#159B75]" /> Registered Business Address
              </h2>
              <p className="text-xs text-[#70817E]">
                Patients discover your pharmacy using these verified coordinates. To pick a pin visually, use Change Business Location in the top bar.
              </p>
            </div>
            {openLocationSelector && (
              <button
                type="button"
                onClick={openLocationSelector}
                className="text-xs font-semibold text-[#159B75] hover:underline"
              >
                Open Header Location Selector
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Business Street Address</label>
            <input
              value={addressLine1}
              onChange={(e) => setAddressLine1(e.target.value)}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold mb-1">City</label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">State</label>
              <input
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Postal Code</label>
              <input
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold mb-1">Business Latitude</label>
              <input
                type="number"
                step="any"
                value={businessLat}
                onChange={(e) => setBusinessLat(e.target.value)}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Business Longitude</label>
              <input
                type="number"
                step="any"
                value={businessLng}
                onChange={(e) => setBusinessLng(e.target.value)}
                className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2 font-mono text-xs"
              />
            </div>
          </div>
        </div>

        <button type="submit" className="pharmiq-gradient-primary rounded-xl px-5 py-2.5 text-xs font-bold text-white">
          Save Settings
        </button>
      </form>

      {settings.licence && (
        <div className="pharmiq-card p-6 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-base font-bold text-[#123D46]">Registered Drug Licence</h2>
            <StatusBadge label={settings.licence.verification_status} />
          </div>
          <p>Licence No: <span className="font-mono font-bold">{settings.licence.licence_number}</span></p>
          <p className="text-[#70817E]">Authority: {settings.licence.issuing_authority}</p>
        </div>
      )}
    </div>
  );
}
