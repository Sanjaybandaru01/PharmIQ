"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Filter, Search, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";

export default function AdminPlatformMonitoringPage() {
  const { adminAreaFilter = "", setAdminAreaFilter } = useAuth();
  const [mon, setMon] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [logSearch, setLogSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("");

  const loadMonitoring = useCallback(() => {
    const qs = adminAreaFilter.trim() ? `?area=${encodeURIComponent(adminAreaFilter.trim())}` : "";
    const logQs = new URLSearchParams({ limit: "60" });
    if (logSearch.trim()) logQs.set("q", logSearch.trim());
    if (actionFilter) logQs.set("action", actionFilter);

    Promise.all([
      apiFetch("/admin/monitoring" + qs).catch(() => null),
      apiFetch<{ items: any[] }>(`/admin/audit-logs?${logQs.toString()}`).catch(() => ({ items: [] })),
      apiFetch<any>("/admin/dashboard").catch(() => null),
    ]).then(([m, l, d]) => {
      setMon(m);
      setLogs(l.items || []);
      setHealth(d?.system_health || null);
    });
  }, [adminAreaFilter, logSearch, actionFilter]);

  useEffect(() => {
    loadMonitoring();
  }, [loadMonitoring]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46]">
            Platform Operations & Audit Logs
          </h1>
          <p className="text-sm text-[#70817E]">
            Live API/database health, OCR failure events, pharmacy stock freshness, and immutable audit logs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {health && (
            <span className="rounded-xl bg-[#EAF7F2] px-3.5 py-2 text-xs font-bold text-[#21865A]">
              API: {health.api_status.toUpperCase()} • DB: {health.database_status.toUpperCase()} • OCR:{" "}
              {health.ai_ocr_service.toUpperCase()}
            </span>
          )}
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
        </div>
      </div>

      {mon && (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="pharmiq-card p-5 space-y-3">
            <h2 className="font-heading text-base font-bold text-[#123D46]">Pharmacy Stock Freshness</h2>
            {mon.pharmacy_freshness_summary.length === 0 ? (
              <p className="text-xs text-[#70817E]">No pharmacies match the current area filter.</p>
            ) : (
              mon.pharmacy_freshness_summary.map((p: any) => (
                <div key={p.pharmacy_id} className="flex items-center justify-between text-xs rounded-xl bg-[#F6FAF9] p-3">
                  <div>
                    <span className="font-semibold text-[#172B2B]">{p.pharmacy_name}</span>
                    {p.city && <p className="text-[11px] text-[#70817E]">{p.city}, {p.state}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    {p.verification_status && <StatusBadge label={p.verification_status} />}
                    <StatusBadge label={p.stock_freshness_mode} />
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="pharmiq-card p-5 space-y-3">
            <h2 className="font-heading text-base font-bold text-[#123D46]">Failed OCR & System Errors</h2>
            {mon.system_errors.length === 0 ? (
              <p className="text-xs text-[#21865A] font-semibold">No failed OCR or system errors logged.</p>
            ) : (
              mon.system_errors.map((e: any) => (
                <div key={e.id} className="text-xs rounded-xl bg-[#FCECEC] p-3 text-[#B83B37] space-y-0.5">
                  <div className="flex justify-between">
                    <span className="font-bold">{e.provider_name}</span>
                    <span className="text-[10px]">{new Date(e.created_at).toLocaleString()}</span>
                  </div>
                  <p>{e.error_message}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <div className="pharmiq-card overflow-x-auto">
        <div className="p-4 border-b border-[#123D46]/10 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-heading text-base font-bold text-[#123D46]">Immutable Security Audit Log</h2>
          <div className="flex flex-wrap gap-2 text-xs">
            <div className="flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-1.5">
              <Search className="w-3.5 h-3.5 text-[#70817E]" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search action, admin ID, or target ID..."
                className="bg-transparent outline-none w-52"
              />
            </div>
            <select
              aria-label="Filter audit logs by action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-1.5 font-semibold"
            >
              <option value="">All Actions</option>
              <option value="PHARMACY_APPROVED">PHARMACY_APPROVED</option>
              <option value="PHARMACY_REJECTED">PHARMACY_REJECTED</option>
              <option value="ADMIN_USER_STATUS_UPDATED">USER_STATUS_UPDATED</option>
              <option value="MEDICINE_CATALOGUE">MEDICINE_CATALOGUE</option>
            </select>
          </div>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F6FAF9] text-[#70817E] uppercase">
            <tr>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Admin / Actor ID</th>
              <th className="px-4 py-3">Target Resource & ID</th>
              <th className="px-4 py-3">Details</th>
              <th className="px-4 py-3">Timestamp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#123D46]/8">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#70817E]">
                  No audit log entries match your filter.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id} className="hover:bg-[#F6FAF9]/60">
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#123D46]">{log.action}</td>
                  <td className="px-4 py-2.5">
                    <span className="font-mono text-[11px]">{log.actor_user_id ? log.actor_user_id.slice(0, 8) : "SYSTEM"}</span>
                    <span className="text-[#70817E] ml-1.5">({log.actor_role || "SYSTEM"})</span>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="font-semibold">{log.resource_type}</span>
                    {log.resource_id && (
                      <span className="font-mono text-[11px] text-[#70817E] ml-1">({log.resource_id.slice(0, 8)})</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-[#70817E] max-w-xs truncate">
                    {log.details ? JSON.stringify(log.details) : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-[#70817E] whitespace-nowrap">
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
