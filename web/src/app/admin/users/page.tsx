"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, Search, Users, X } from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";

const PAGE_SIZE = 15;

export default function AdminUsersPage() {
  const { showToast } = useToast();
  const [users, setUsers] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<any | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Strictly fetch registered PATIENT accounts only (Owners belong on /admin/owners)
      const qs = new URLSearchParams({
        role: "PATIENT",
        page: String(page),
        page_size: String(PAGE_SIZE),
      });
      if (statusFilter) qs.set("status", statusFilter);
      if (search.trim()) qs.set("q", search.trim());
      const res = await apiFetch<{ total: number; items: any[] }>(`/admin/users?${qs.toString()}`);
      setUsers(res.items || []);
      setTotal(res.total ?? 0);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load patient accounts.");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  const handleConfirmToggleStatus = async () => {
    if (!confirmTarget) return;
    const next = confirmTarget.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    try {
      await apiFetch(`/admin/users/${confirmTarget.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: next, reason: `Admin updated status to ${next}` }),
      });
      showToast("Patient status updated", `${confirmTarget.full_name} is now ${next}.`, "success");
      setConfirmTarget(null);
      await load();
    } catch (err) {
      showToast("Action failed", err instanceof ApiError ? err.message : "Could not update user.", "error");
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46] flex items-center gap-2">
            <Users className="w-6 h-6 text-[#159B75]" /> Patient Users Management
          </h1>
          <p className="text-sm text-[#70817E]">
            Manage registered patient accounts ({total} total). Pharmacy owners are managed under Owners.
          </p>
        </div>
      </div>

      <div className="pharmiq-card p-4 flex flex-wrap items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            load();
          }}
          className="flex flex-1 min-w-[240px] items-center gap-2 rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
        >
          <Search className="w-4 h-4 text-[#70817E]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search patients by name, email, or phone..."
            className="w-full bg-transparent text-xs outline-none"
          />
        </form>

        <select
          aria-label="Filter by account status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs font-semibold"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="SUSPENDED">SUSPENDED</option>
          <option value="PENDING_VERIFICATION">PENDING VERIFICATION</option>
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
              <th className="px-4 py-3">Patient Name & Email</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Registered</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#123D46]/8">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#70817E]">
                  Loading registered patients...
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#70817E]">
                  No registered patients match the selected filters.
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id} className="hover:bg-[#F6FAF9]/60">
                  <td className="px-4 py-3">
                    <p className="font-bold text-[#123D46]">{u.full_name}</p>
                    <p className="text-[#70817E]">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 font-mono">{u.mobile_number || "Not provided"}</td>
                  <td className="px-4 py-3 text-[#70817E]">{new Date(u.created_at).toLocaleDateString()}</td>
                  <td className="px-4 py-3">
                    <StatusBadge label={u.status} />
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => setSelectedUser(u)}
                      className="rounded-lg border border-[#123D46]/15 bg-white px-2.5 py-1.5 font-semibold text-[#123D46] inline-flex items-center gap-1 hover:bg-[#F6FAF9]"
                    >
                      <Eye className="w-3.5 h-3.5" /> View Details
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(u)}
                      className={`rounded-lg px-2.5 py-1.5 font-semibold ${
                        u.status === "SUSPENDED"
                          ? "bg-[#EAF7F2] text-[#21865A] hover:bg-[#D7F0E6]"
                          : "border border-[#D9534F]/40 text-[#D9534F] hover:bg-[#FCECEC]"
                      }`}
                    >
                      {u.status === "SUSPENDED" ? "Activate" : "Deactivate"}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-[#70817E]">
        <span>
          Page {page} of {totalPages} ({total} patients)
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

      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <div className="pharmiq-card w-full max-w-md bg-white p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
              <h2 className="font-heading text-base font-bold text-[#123D46]">Patient Account Details</h2>
              <button type="button" onClick={() => setSelectedUser(null)} aria-label="Close user details">
                <X className="w-4 h-4 text-[#70817E]" />
              </button>
            </div>
            <div className="space-y-2">
              <p><span className="font-semibold text-[#70817E]">User ID:</span> <span className="font-mono">{selectedUser.id}</span></p>
              <p><span className="font-semibold text-[#70817E]">Full Name:</span> {selectedUser.full_name}</p>
              <p><span className="font-semibold text-[#70817E]">Email:</span> {selectedUser.email}</p>
              <p><span className="font-semibold text-[#70817E]">Phone:</span> {selectedUser.mobile_number || "Not provided"}</p>
              <p><span className="font-semibold text-[#70817E]">Role:</span> {selectedUser.role}</p>
              <p><span className="font-semibold text-[#70817E]">Status:</span> <StatusBadge label={selectedUser.status} /></p>
              <p><span className="font-semibold text-[#70817E]">Registered At:</span> {new Date(selectedUser.created_at).toLocaleString()}</p>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={confirmTarget?.status === "SUSPENDED" ? "Activate Patient Account?" : "Deactivate Patient Account?"}
        description={`Confirm updating account status for ${confirmTarget?.full_name || "this patient"} (${confirmTarget?.email || ""}).`}
        confirmLabel={confirmTarget?.status === "SUSPENDED" ? "Activate Account" : "Deactivate Account"}
        danger={confirmTarget?.status !== "SUSPENDED"}
        onConfirm={handleConfirmToggleStatus}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
