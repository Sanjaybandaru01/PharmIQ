"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, ChevronLeft, ChevronRight, Eye, Search, X } from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";

const PAGE_SIZE = 15;

export default function AdminOwnersPage() {
  const { showToast } = useToast();
  const [owners, setOwners] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [verificationFilter, setVerificationFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedOwner, setSelectedOwner] = useState<any | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<any | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        page_size: String(PAGE_SIZE),
      });
      if (verificationFilter) qs.set("verification_status", verificationFilter);
      if (search.trim()) qs.set("q", search.trim());
      const res = await apiFetch<{ total: number; items: any[] }>(`/admin/owners?${qs.toString()}`);
      setOwners(res.items || []);
      setTotal(res.total ?? 0);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load pharmacy owners.");
    } finally {
      setLoading(false);
    }
  }, [page, verificationFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  const handleToggleAccountStatus = async () => {
    if (!confirmTarget) return;
    const next = confirmTarget.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    try {
      await apiFetch(`/admin/users/${confirmTarget.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: next, reason: `Admin updated owner status to ${next}` }),
      });
      showToast("Owner status updated", `${confirmTarget.full_name} is now ${next}.`, "success");
      setConfirmTarget(null);
      await load();
    } catch (err) {
      showToast("Action failed", err instanceof ApiError ? err.message : "Unable to update owner.", "error");
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46] flex items-center gap-2">
          <Building2 className="w-6 h-6 text-[#159B75]" /> Pharmacy Owners Management
        </h1>
        <p className="text-sm text-[#70817E]">
          Registered pharmacy owners paired strictly with their own pharmacy ({total} total).
        </p>
      </div>

      <div className="pharmiq-card p-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-1 min-w-[240px] items-center gap-2 rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2">
          <Search className="w-4 h-4 text-[#70817E]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search owner name, email, phone, pharmacy, or city..."
            className="w-full bg-transparent text-xs outline-none"
          />
        </div>
        <select
          aria-label="Filter by pharmacy verification status"
          value={verificationFilter}
          onChange={(e) => {
            setVerificationFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs font-semibold"
        >
          <option value="">All Pharmacy Statuses</option>
          <option value="PENDING">PENDING</option>
          <option value="APPROVED">APPROVED</option>
          <option value="REJECTED">REJECTED</option>
          <option value="UNREGISTERED">UNREGISTERED</option>
        </select>
      </div>

      {error && (
        <div className="rounded-xl border border-[#D9534F]/40 bg-[#FCECEC] p-4 text-xs font-semibold text-[#D9534F]">
          {error}
        </div>
      )}

      <div className="pharmiq-card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#123D46]/10 bg-[#F6FAF9] text-[#70817E] uppercase">
            <tr>
              <th className="px-4 py-3">Owner & Contact</th>
              <th className="px-4 py-3">Associated Pharmacy</th>
              <th className="px-4 py-3">Registered</th>
              <th className="px-4 py-3">Verification</th>
              <th className="px-4 py-3">Account</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#123D46]/8">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#70817E]">
                  Loading pharmacy owners...
                </td>
              </tr>
            ) : owners.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#70817E]">
                  No pharmacy owners match the current filters.
                </td>
              </tr>
            ) : (
              owners.map((o) => (
                <tr key={o.id} className="hover:bg-[#F6FAF9]/60">
                  <td className="px-4 py-3">
                    <p className="font-bold text-[#123D46]">{o.full_name}</p>
                    <p className="text-[#70817E]">{o.email}</p>
                    <p className="font-mono text-[11px] text-[#70817E]">{o.mobile_number}</p>
                  </td>
                  <td className="px-4 py-3">
                    {o.pharmacy ? (
                      <>
                        <p className="font-semibold text-[#172B2B]">{o.pharmacy.name}</p>
                        <p className="text-[11px] text-[#70817E]">{o.pharmacy.city || "Location unset"}</p>
                      </>
                    ) : (
                      <span className="text-[#70817E]">No pharmacy submitted yet</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-[#70817E]">{new Date(o.created_at).toLocaleDateString()}</td>
                  <td className="px-4 py-3">
                    <StatusBadge label={o.pharmacy?.verification_status || "UNREGISTERED"} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge label={o.status} />
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => setSelectedOwner(o)}
                      className="rounded-lg border border-[#123D46]/15 bg-white px-2.5 py-1.5 font-semibold text-[#123D46] inline-flex items-center gap-1 hover:bg-[#F6FAF9]"
                    >
                      <Eye className="w-3.5 h-3.5" /> View Details
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(o)}
                      className="rounded-lg border border-[#123D46]/15 px-2.5 py-1.5 font-semibold hover:bg-[#EAF7F2]"
                    >
                      {o.status === "SUSPENDED" ? "Activate" : "Suspend"}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-xs text-[#70817E]">
        <span>
          Page {page} of {totalPages} ({total} owners)
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-xl border border-[#123D46]/15 bg-white px-3 py-1.5 font-semibold text-[#123D46] disabled:opacity-40 inline-flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-xl border border-[#123D46]/15 bg-white px-3 py-1.5 font-semibold text-[#123D46] disabled:opacity-40 inline-flex items-center gap-1"
          >
            Next <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {selectedOwner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <div className="pharmiq-card w-full max-w-lg bg-white p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
              <h2 className="font-heading text-base font-bold text-[#123D46]">Owner & Associated Pharmacy</h2>
              <button type="button" onClick={() => setSelectedOwner(null)} aria-label="Close owner details">
                <X className="w-4 h-4 text-[#70817E]" />
              </button>
            </div>
            <div className="space-y-2">
              <p><span className="font-semibold text-[#70817E]">Owner Name:</span> {selectedOwner.full_name}</p>
              <p><span className="font-semibold text-[#70817E]">Email:</span> {selectedOwner.email}</p>
              <p><span className="font-semibold text-[#70817E]">Phone:</span> {selectedOwner.mobile_number}</p>
              <p><span className="font-semibold text-[#70817E]">Account Status:</span> <StatusBadge label={selectedOwner.status} /></p>
              <p><span className="font-semibold text-[#70817E]">Registered:</span> {new Date(selectedOwner.created_at).toLocaleString()}</p>
            </div>
            <div className="rounded-xl bg-[#F6FAF9] border border-[#123D46]/10 p-4 space-y-1.5">
              <h3 className="font-heading text-xs font-bold text-[#123D46]">Associated Pharmacy</h3>
              {selectedOwner.pharmacy ? (
                <>
                  <p className="font-bold text-sm text-[#123D46]">{selectedOwner.pharmacy.name}</p>
                  <p>Status: <StatusBadge label={selectedOwner.pharmacy.verification_status} /></p>
                  <p>Licence No: <span className="font-mono">{selectedOwner.pharmacy.licence_number || "N/A"}</span></p>
                  <p>Contact: {selectedOwner.pharmacy.contact_number}</p>
                  <p>Address: {selectedOwner.pharmacy.address || "Not provided"}</p>
                </>
              ) : (
                <p className="text-[#70817E]">This owner has not registered a pharmacy yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={confirmTarget?.status === "SUSPENDED" ? "Activate Owner Account?" : "Suspend Owner Account?"}
        description={`Confirm updating owner account access for ${confirmTarget?.full_name || ""}.`}
        confirmLabel={confirmTarget?.status === "SUSPENDED" ? "Activate" : "Suspend"}
        danger={confirmTarget?.status !== "SUSPENDED"}
        onConfirm={handleToggleAccountStatus}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
