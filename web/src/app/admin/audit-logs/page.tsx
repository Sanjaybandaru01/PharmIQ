"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, Search, ShieldCheck } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: "100" });
      if (search.trim()) qs.set("q", search.trim());
      if (actionFilter) qs.set("action", actionFilter);
      const res = await apiFetch<{ items: any[] }>(`/admin/audit-logs?${qs.toString()}`);
      setLogs(res.items || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load audit logs.");
    } finally {
      setLoading(false);
    }
  }, [search, actionFilter]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46] flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#159B75]" /> Security & Compliance Audit Logs
          </h1>
          <p className="text-sm text-[#70817E] mt-1">
            Immutable log of approvals, rejections, user account changes, and catalogue updates.
          </p>
        </div>
        <button
          type="button"
          onClick={loadLogs}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9]"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh Logs
        </button>
      </div>

      <div className="pharmiq-card p-4 flex flex-wrap items-center gap-3 text-xs">
        <div className="flex flex-1 min-w-[240px] items-center gap-2 rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2">
          <Search className="w-4 h-4 text-[#70817E]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search action, admin ID, or target ID..."
            className="w-full bg-transparent outline-none"
          />
        </div>
        <select
          aria-label="Filter audit logs by action"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 font-semibold"
        >
          <option value="">All Actions</option>
          <option value="PHARMACY_APPROVED">PHARMACY_APPROVED</option>
          <option value="PHARMACY_REJECTED">PHARMACY_REJECTED</option>
          <option value="ADMIN_USER_STATUS_UPDATED">ADMIN_USER_STATUS_UPDATED</option>
          <option value="MEDICINE_CATALOGUE">MEDICINE_CATALOGUE</option>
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
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Admin / Actor ID</th>
              <th className="px-4 py-3">Target Resource & ID</th>
              <th className="px-4 py-3">Details</th>
              <th className="px-4 py-3">Timestamp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#123D46]/8">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#70817E]">
                  Loading audit logs...
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#70817E]">
                  No audit log entries match your filter.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id} className="hover:bg-[#F6FAF9]/60">
                  <td className="px-4 py-3 font-mono font-semibold text-[#123D46]">{log.action}</td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-[11px]">{log.actor_user_id ? log.actor_user_id.slice(0, 8) : "SYSTEM"}</span>
                    <span className="text-[#70817E] ml-1.5">({log.actor_role || "SYSTEM"})</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-semibold">{log.resource_type}</span>
                    {log.resource_id && (
                      <span className="font-mono text-[11px] text-[#70817E] ml-1">({log.resource_id.slice(0, 8)})</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-[#70817E] max-w-md truncate">
                    {log.details ? JSON.stringify(log.details) : "—"}
                  </td>
                  <td className="px-4 py-3 text-[#70817E] whitespace-nowrap">
                    {new Date(log.created_at).toLocaleString()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
