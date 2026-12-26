"use client";

import React, { useEffect, useState } from "react";
import { Building2, Clock, FileCheck, MapPin, Phone } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";

export default function PharmacyProfilePage() {
  const [profile, setProfile] = useState<any>(null);

  useEffect(() => {
    apiFetch("/pharmacy/settings")
      .then((res) => setProfile(res))
      .catch(() => {});
  }, []);

  if (!profile) {
    return <div className="p-8 text-center text-sm text-[#70817E]">Loading pharmacy profile...</div>;
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#EAF7F2] text-[#159B75] flex items-center justify-center">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-heading text-2xl font-extrabold text-[#123D46]">{profile.name}</h1>
              <StatusBadge label={profile.verification_status} />
            </div>
            <p className="text-xs text-[#70817E]">Owner: {profile.owner_name} • {profile.email}</p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="pharmiq-card p-5 space-y-2.5 text-xs">
          <h2 className="font-heading text-sm font-bold text-[#123D46]">Contact & Location</h2>
          <p className="flex items-center gap-2 text-[#172B2B]">
            <Phone className="w-4 h-4 text-[#159B75]" /> {profile.contact_number}
          </p>
          {profile.location && (
            <p className="flex items-start gap-2 text-[#70817E]">
              <MapPin className="w-4 h-4 text-[#159B75] shrink-0 mt-0.5" />
              <span>
                {profile.location.address_line_1}, {profile.location.city}, {profile.location.state}{" "}
                {profile.location.postal_code}
              </span>
            </p>
          )}
          {profile.operating_hours && (
            <p className="flex items-center gap-2 text-[#70817E]">
              <Clock className="w-4 h-4 text-[#159B75]" />
              Mon–Sat: {profile.operating_hours.mon_sat || "N/A"} • Sun: {profile.operating_hours.sun || "N/A"}
            </p>
          )}
        </div>

        {profile.licence && (
          <div className="pharmiq-card p-5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-heading text-sm font-bold text-[#123D46] flex items-center gap-1.5">
                <FileCheck className="w-4 h-4 text-[#159B75]" /> Pharmacy Drug Licence
              </h2>
              <StatusBadge label={profile.licence.verification_status} />
            </div>
            <p>
              Licence Number: <strong className="font-mono text-[#123D46]">{profile.licence.licence_number}</strong>
            </p>
            <p className="text-[#70817E]">Type: {profile.licence.licence_type}</p>
            <p className="text-[#70817E]">Authority: {profile.licence.issuing_authority}</p>
          </div>
        )}
      </div>
    </div>
  );
}
