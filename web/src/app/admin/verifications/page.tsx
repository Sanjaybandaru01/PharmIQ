"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileCheck,
  Filter,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { API_BASE, apiFetch, ApiError } from "@/lib/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";

const PAGE_SIZE = 15;

export default function AdminVerificationsPage() {
  const { showToast } = useToast();
  const { adminAreaFilter = "", setAdminAreaFilter } = useAuth();
  const [pharmacies, setPharmacies] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const [selectedDetails, setSelectedDetails] = useState<any | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    pharmacy: any;
    status: "APPROVED" | "REJECTED";
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Strictly fetch ONLY PENDING pharmacy applications
      const qs = new URLSearchParams({
        status: "PENDING",
        page: String(page),
        page_size: String(PAGE_SIZE),
      });
      if (adminAreaFilter.trim()) qs.set("area", adminAreaFilter.trim());
      if (search.trim()) qs.set("q", search.trim());

      const res = await apiFetch<{ total: number; items: any[] }>(`/admin/pharmacies?${qs.toString()}`);
      const pendingOnly = (res.items || []).filter(
        (p) => String(p.verification_status).toUpperCase() === "PENDING"
      );
      setPharmacies(pendingOnly);
      setTotal(res.total ?? pendingOnly.length);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load pending verifications.");
    } finally {
      setLoading(false);
    }
  }, [adminAreaFilter, page, search]);

  useEffect(() => {
    load();
  }, [load]);

  const requestAction = (pharmacy: any, status: "APPROVED" | "REJECTED") => {
    const trimmedReason = (reasons[pharmacy.id] || "").trim();
    if (status === "REJECTED" && !trimmedReason) {
      showToast("Reason required", "Please enter a rejection reason before rejecting this application.", "warning");
      return;
    }
    setPendingAction({ pharmacy, status });
  };

  const confirmAndExecute = async () => {
    if (!pendingAction) return;
    const { pharmacy, status } = pendingAction;
    const trimmedReason = (reasons[pharmacy.id] || "").trim();
    setSubmittingId(pharmacy.id);
    setPendingAction(null);
    try {
      const updated = await apiFetch<any>(`/admin/pharmacies/${pharmacy.id}/verification`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          reason: trimmedReason || undefined,
          hours_verified: status === "APPROVED",
        }),
      });
      // Immediately remove the approved/rejected application from the Pending queue and refresh counts
      setPharmacies((prev) => prev.filter((row) => row.id !== pharmacy.id));
      setTotal((prev) => Math.max(0, prev - 1));
      showToast(
        "Verification updated",
        `${pharmacy.name} marked ${updated.verification_status || status} and moved out of Pending.`,
        "success"
      );
      await load();
    } catch (err) {
      showToast("Action failed", err instanceof ApiError ? err.message : "Error updating pharmacy.", "error");
    } finally {
      setSubmittingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46] flex items-center gap-2">
            <Clock className="w-6 h-6 text-[#B87A14]" /> Pending Pharmacy Verifications
          </h1>
          <p className="text-sm text-[#70817E] mt-1">
            Only applications with PENDING status appear here ({total} awaiting review). Approved and rejected applications move automatically to their respective lists.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {adminAreaFilter && (
            <div className="inline-flex items-center gap-2 rounded-xl border border-[#159B75]/35 bg-[#EAF7F2] px-3.5 py-2 text-xs font-semibold text-[#123D46]">
              <Filter className="w-3.5 h-3.5 text-[#159B75]" />
              <span>Active Area Filter: {adminAreaFilter}</span>
              <button
                type="button"
                onClick={() => setAdminAreaFilter?.("")}
                className="rounded-md p-0.5 text-[#70817E] hover:text-[#D9534F]"
                aria-label="Clear filter"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <Link
            href="/admin/approved"
            className="rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2 text-xs font-semibold text-[#21865A] hover:bg-[#EAF7F2]"
          >
            View Approved →
          </Link>
        </div>
      </div>

      <div className="pharmiq-card p-4 flex items-center gap-2">
        <Search className="w-4 h-4 text-[#70817E]" />
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search pending pharmacies by name, owner, licence, or address..."
          className="w-full bg-transparent text-xs outline-none"
        />
      </div>

      {error && (
        <div className="rounded-xl border border-[#D9534F]/40 bg-[#FCECEC] p-4 text-xs font-semibold text-[#D9534F]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="pharmiq-card p-8 text-center text-sm text-[#70817E]">Loading pending pharmacy applications...</div>
      ) : pharmacies.length === 0 ? (
        <div className="pharmiq-card p-8 text-center space-y-2">
          <p className="font-heading text-base font-bold text-[#123D46]">No Pending Applications</p>
          <p className="text-xs text-[#70817E]">
            All submitted pharmacy licence applications have been reviewed. Check Approved Pharmacies or Rejected Applications.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {pharmacies.map((p) => (
            <div key={p.id} className="pharmiq-card p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="font-heading text-lg font-bold text-[#123D46]">{p.name}</h3>
                    <StatusBadge label={p.verification_status} />
                  </div>
                  <p className="text-xs text-[#70817E]">
                    Owner: {p.owner_name} • {p.email} • {p.contact_number}
                  </p>
                  {p.location && <p className="text-xs text-[#172B2B]">{p.location.address}</p>}
                  <p className="text-[11px] text-[#70817E]">
                    Submitted: {new Date(p.created_at).toLocaleString()}
                  </p>
                </div>

                {p.licence && (
                  <div className="rounded-xl bg-[#F6FAF9] border border-[#123D46]/10 p-3 text-xs space-y-1">
                    <p className="font-semibold text-[#123D46] flex items-center gap-1.5">
                      <FileCheck className="w-4 h-4 text-[#159B75]" />
                      Licence: <span className="font-mono">{p.licence.licence_number}</span>
                    </p>
                    <p className="text-[#70817E]">{p.licence.issuing_authority}</p>
                    {p.licence.signed_document_url && (
                      <a
                        href={`${API_BASE.replace("/api/v1", "")}${p.licence.signed_document_url}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#159B75] font-semibold hover:underline inline-block"
                      >
                        Review Uploaded Document ↗
                      </a>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#123D46]/8">
                <input
                  type="text"
                  placeholder="Optional note or mandatory rejection reason..."
                  value={reasons[p.id] || ""}
                  onChange={(e) => setReasons({ ...reasons, [p.id]: e.target.value })}
                  className="flex-1 min-w-[240px] rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedDetails(p)}
                    className="rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9] inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" /> View Details
                  </button>
                  <button
                    type="button"
                    disabled={submittingId === p.id}
                    onClick={() => requestAction(p, "APPROVED")}
                    className="pharmiq-gradient-primary rounded-xl px-4 py-2 text-xs font-bold text-white inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Approve
                  </button>
                  <button
                    type="button"
                    disabled={submittingId === p.id}
                    onClick={() => requestAction(p, "REJECTED")}
                    className="rounded-xl border border-[#D9534F]/40 px-4 py-2 text-xs font-bold text-[#D9534F] hover:bg-[#FCECEC] inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <XCircle className="w-4 h-4" /> Reject
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between text-xs text-[#70817E]">
          <span>
            Page {page} of {totalPages} ({total} pending)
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
      )}

      {selectedDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <div className="pharmiq-card w-full max-w-lg bg-white p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
              <h2 className="font-heading text-base font-bold text-[#123D46]">Application Details: {selectedDetails.name}</h2>
              <button type="button" onClick={() => setSelectedDetails(null)} aria-label="Close application details">
                <X className="w-4 h-4 text-[#70817E]" />
              </button>
            </div>
            <div className="space-y-2">
              <p><span className="font-semibold text-[#70817E]">Owner:</span> {selectedDetails.owner_name}</p>
              <p><span className="font-semibold text-[#70817E]">Email:</span> {selectedDetails.email}</p>
              <p><span className="font-semibold text-[#70817E]">Phone:</span> {selectedDetails.contact_number}</p>
              <p><span className="font-semibold text-[#70817E]">Address:</span> {selectedDetails.location?.address || "N/A"}</p>
              <p><span className="font-semibold text-[#70817E]">Submitted:</span> {new Date(selectedDetails.created_at).toLocaleString()}</p>
              {selectedDetails.licence && (
                <p><span className="font-semibold text-[#70817E]">Licence Number:</span> {selectedDetails.licence.licence_number}</p>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.status === "APPROVED" ? "Approve Pharmacy Application?" : "Reject Pharmacy Application?"}
        description={
          pendingAction?.status === "APPROVED"
            ? `Approve "${pendingAction?.pharmacy?.name || ""}"? It will move immediately to Approved Pharmacies and unlock patient visibility.`
            : `Reject "${pendingAction?.pharmacy?.name || ""}" with reason "${reasons[pendingAction?.pharmacy?.id || ""] || ""}"? It will move to Rejected Applications.`
        }
        confirmLabel={pendingAction?.status === "APPROVED" ? "Confirm Approval" : "Confirm Rejection"}
        danger={pendingAction?.status === "REJECTED"}
        onConfirm={confirmAndExecute}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  );
}
