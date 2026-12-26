"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, Trash2, User } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

export default function PatientProfilePage() {
  const { logout } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [me, setMe] = useState<any>(null);
  const [fullName, setFullName] = useState("");
  const [city, setCity] = useState("");
  const [allergies, setAllergies] = useState("");
  const [deleteDialog, setDeleteDialog] = useState(false);

  const load = () => {
    apiFetch<any>("/patients/me")
      .then((res) => {
        setMe(res);
        setFullName(res.user.full_name);
        setCity(res.profile.default_city || "");
        setAllergies(res.profile.allergies_note || "");
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/patients/me", {
        method: "PATCH",
        body: JSON.stringify({ full_name: fullName, default_city: city, allergies_note: allergies }),
      });
      showToast("Profile updated", "Your details have been saved.", "success");
      load();
    } catch (err) {
      showToast("Error", err instanceof ApiError ? err.message : "Failed to save.", "error");
    }
  };

  const toggleConsent = async (consentType: string, granted: boolean) => {
    try {
      await apiFetch("/patients/me/consents", {
        method: "POST",
        body: JSON.stringify({ consent_type: consentType, granted }),
      });
      showToast("Consent updated", `${consentType} preference saved.`, "success");
      load();
    } catch {
      showToast("Error", "Unable to update consent.", "error");
    }
  };

  const handleDeletionRequest = async () => {
    try {
      await apiFetch("/patients/me/deletion-request", { method: "POST" });
      showToast("Deletion requested", "Account deletion request logged.", "info");
      setDeleteDialog(false);
      await logout();
      router.push("/");
    } catch {
      showToast("Error", "Could not submit deletion request.", "error");
    }
  };

  if (!me) {
    return <div className="p-8 text-center text-sm text-[#70817E]">Loading profile...</div>;
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-[#EAF7F2] text-[#159B75] flex items-center justify-center">
          <User className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-heading text-2xl font-extrabold text-[#123D46]">Patient Profile & Privacy</h1>
          <p className="text-xs text-[#70817E]">{me.user.email} • {me.user.mobile_number}</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="pharmiq-card p-6 space-y-4">
        <h2 className="font-heading text-base font-bold text-[#123D46]">Personal Details</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold mb-1">Full Name</label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Default City</label>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Known Allergies / Pharmacist Note (Optional)</label>
          <textarea
            rows={2}
            value={allergies}
            onChange={(e) => setAllergies(e.target.value)}
            className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2 text-sm"
          />
        </div>
        <button type="submit" className="pharmiq-gradient-primary rounded-xl px-5 py-2.5 text-xs font-bold text-white">
          Save Profile
        </button>
      </form>

      <div className="pharmiq-card p-6 space-y-3">
        <h2 className="font-heading text-base font-bold text-[#123D46] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#159B75]" /> Consent Settings
        </h2>
        {me.consents.map((c: any) => (
          <div key={c.id} className="flex items-center justify-between rounded-xl bg-[#F6FAF9] p-3 text-xs">
            <div>
              <p className="font-bold text-[#172B2B]">{c.consent_type.replaceAll("_", " ")}</p>
              <p className="text-[#70817E]">Version {c.consent_version}</p>
            </div>
            <button
              type="button"
              onClick={() => toggleConsent(c.consent_type, !c.granted)}
              className={`rounded-lg px-3 py-1.5 font-semibold ${
                c.granted ? "bg-[#EAF7F2] text-[#21865A]" : "bg-[#FCECEC] text-[#D9534F]"
              }`}
            >
              {c.granted ? "Granted" : "Revoked"}
            </button>
          </div>
        ))}
      </div>

      <div className="pharmiq-card p-6 border-[#D9534F]/25 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-base font-bold text-[#D9534F]">Account Deletion Request</h2>
          <p className="text-xs text-[#70817E]">
            Initiate deletion of your PHARMIQ patient account and private prescription records.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDeleteDialog(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#D9534F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#c14440]"
        >
          <Trash2 className="w-4 h-4" /> Request Deletion
        </button>
      </div>

      <ConfirmDialog
        open={deleteDialog}
        title="Request account deletion?"
        description="Your account status will be marked for compliance deletion and you will be signed out."
        confirmLabel="Submit Deletion Request"
        danger
        onConfirm={handleDeletionRequest}
        onCancel={() => setDeleteDialog(false)}
      />
    </div>
  );
}
