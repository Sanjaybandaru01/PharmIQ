"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileCheck,
  Filter,
  Search,
  Store,
  X,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { API_BASE, apiFetch, ApiError } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";

const PAGE_SIZE = 15;

interface AdminPharmacyDirectoryProps {
  mode: "ALL" | "APPROVED" | "REJECTED";
  title: string;
  subtitle: string;
}

export function AdminPharmacyDirectory({ mode, title, subtitle }: AdminPharmacyDirectoryProps) {
  const { adminAreaFilter = "", setAdminAreaFilter } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(mode === "ALL" ? "" : mode);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<any | null>(null);

  const effectiveStatus = mode === "ALL" ? statusFilter : mode;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        page_size: String(PAGE_SIZE),
      });
      if (effectiveStatus) qs.set("status", effectiveStatus);
      if (adminAreaFilter.trim()) qs.set("area", adminAreaFilter.trim());
      if (search.trim()) qs.set("q", search.trim());

      const res = await apiFetch<{ total: number; items: any[] }>(`/admin/pharmacies?${qs.toString()}`);
      // Enforce strict status separation on Approved and Rejected pages
      const filteredItems =
        mode === "ALL"
          ? res.items || []
          : (res.items || []).filter((p) => String(p.verification_status).toUpperCase() === mode);
      setItems(filteredItems);
      setTotal(res.total ?? filteredItems.length);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load pharmacy records.");
    } finally {
      setLoading(false);
    }
  }, [page, effectiveStatus, adminAreaFilter, search, mode]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46] flex items-center gap-2">
            {mode === "APPROVED" ? (
              <CheckCircle2 className="w-6 h-6 text-[#21865A]" />
            ) : mode === "REJECTED" ? (
              <XCircle className="w-6 h-6 text-[#D9534F]" />
            ) : (
              <Store className="w-6 h-6 text-[#159B75]" />
            )}
            {title}
          </h1>
          <p className="text-sm text-[#70817E] mt-1">
            {subtitle} ({total} record{total === 1 ? "" : "s"})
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
            href="/admin/verifications"
            className="rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9]"
          >
            Pending Queue →
          </Link>
        </div>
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
            placeholder="Search pharmacy name, owner, licence number, contact, or address..."
            className="w-full bg-transparent text-xs outline-none"
          />
        </div>
        {mode === "ALL" && (
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs font-semibold"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">PENDING</option>
            <option value="APPROVED">APPROVED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="SUSPENDED">SUSPENDED</option>
          </select>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-[#D9534F]/40 bg-[#FCECEC] p-4 text-xs font-semibold text-[#D9534F]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="pharmiq-card p-8 text-center text-sm text-[#70817E]">Loading pharmacy records...</div>
      ) : items.length === 0 ? (
        <div className="pharmiq-card p-8 text-center text-sm text-[#70817E]">
          No {mode === "ALL" ? "registered pharmacies" : `${mode.toLowerCase()} applications`} found.
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((p) => (
            <div key={p.id} className="pharmiq-card p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="font-heading text-lg font-bold text-[#123D46]">{p.name}</h2>
                    <StatusBadge label={p.verification_status} />
                  </div>
                  <p className="text-xs text-[#70817E]">
                    Owner: <strong className="text-[#172B2B]">{p.owner_name}</strong> • {p.email} • {p.contact_number}
                  </p>
                  {p.location && <p className="text-xs text-[#172B2B]">{p.location.address}</p>}
                  {p.licence && (
                    <p className="text-xs text-[#70817E]">
                      Licence: <span className="font-mono font-semibold text-[#123D46]">{p.licence.licence_number}</span>
                    </p>
                  )}
                  {p.verification_status === "APPROVED" && p.verified_at && (
                    <p className="text-xs font-medium text-[#21865A]">
                      Approved on {new Date(p.verified_at).toLocaleString()}
                      {p.verified_by_admin_name ? ` by ${p.verified_by_admin_name}` : ""}
                    </p>
                  )}
                  {p.verification_status === "REJECTED" && (
                    <div className="rounded-xl bg-[#FCECEC] border border-[#D9534F]/30 px-3 py-2 text-xs text-[#B83B37] space-y-0.5 mt-1">
                      <p className="font-bold">Rejection Reason: {p.rejection_reason || "No reason recorded."}</p>
                      <p className="text-[11px]">
                        Reviewed by: {p.verified_by_admin_name || p.verified_by_admin_id || "Admin"} •{" "}
                        {p.verified_at ? new Date(p.verified_at).toLocaleString() : ""}
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {p.licence?.signed_document_url && (
                    <a
                      href={`${API_BASE.replace("/api/v1", "")}${p.licence.signed_document_url}`}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl border border-[#159B75]/30 bg-[#EAF7F2] px-3 py-2 text-xs font-bold text-[#159B75] inline-flex items-center gap-1"
                    >
                      <FileCheck className="w-3.5 h-3.5" /> Inspect Licence ↗
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelected(p)}
                    className="rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9] inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" /> View Details
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-[#70817E]">
        <span>
          Page {page} of {totalPages} ({total} total)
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

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <div className="pharmiq-card w-full max-w-lg bg-white p-6 space-y-4 shadow-2xl text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
              <div className="flex items-center gap-2">
                <h2 className="font-heading text-base font-bold text-[#123D46]">{selected.name}</h2>
                <StatusBadge label={selected.verification_status} />
              </div>
              <button type="button" onClick={() => setSelected(null)} aria-label="Close pharmacy details">
                <X className="w-4 h-4 text-[#70817E]" />
              </button>
            </div>
            <div className="space-y-2">
              <p><span className="font-semibold text-[#70817E]">Pharmacy ID:</span> <span className="font-mono">{selected.id}</span></p>
              <p><span className="font-semibold text-[#70817E]">Owner:</span> {selected.owner_name}</p>
              <p><span className="font-semibold text-[#70817E]">Email:</span> {selected.email}</p>
              <p><span className="font-semibold text-[#70817E]">Phone:</span> {selected.contact_number}</p>
              <p><span className="font-semibold text-[#70817E]">Address:</span> {selected.location?.address || "N/A"}</p>
              <p><span className="font-semibold text-[#70817E]">Submitted:</span> {new Date(selected.created_at).toLocaleString()}</p>
              {selected.verified_at && (
                <p><span className="font-semibold text-[#70817E]">Reviewed At:</span> {new Date(selected.verified_at).toLocaleString()}</p>
              )}
              {(selected.verified_by_admin_name || selected.verified_by_admin_id) && (
                <p><span className="font-semibold text-[#70817E]">Reviewed By:</span> {selected.verified_by_admin_name || selected.verified_by_admin_id}</p>
              )}
              {selected.rejection_reason && (
                <p className="text-[#D9534F] font-semibold">Rejection Reason: {selected.rejection_reason}</p>
              )}
              {selected.licence && (
                <div className="rounded-xl bg-[#F6FAF9] border border-[#123D46]/10 p-3 space-y-1">
                  <p className="font-bold text-[#123D46]">Licence: {selected.licence.licence_number}</p>
                  <p className="text-[#70817E]">Authority: {selected.licence.issuing_authority}</p>
                  {selected.licence.signed_document_url && (
                    <a
                      href={`${API_BASE.replace("/api/v1", "")}${selected.licence.signed_document_url}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#159B75] font-bold hover:underline inline-block"
                    >
                      Open Submitted Licence Document ↗
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
