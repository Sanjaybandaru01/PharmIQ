"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  BrainCircuit,
  Building2,
  CheckCircle2,
  Clock,
  Pill,
  RefreshCw,
  Store,
  Users,
  XCircle,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { SkeletonCard } from "@/components/ui/SkeletonCard";

export default function AdminDashboardPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch("/admin/dashboard");
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load admin overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
    const handleFocus = () => loadOverview();
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [loadOverview]);

  if (loading && !data) {
    return (
      <div className="grid gap-4 md:grid-cols-3">
        <SkeletonCard rows={2} />
        <SkeletonCard rows={2} />
        <SkeletonCard rows={2} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="pharmiq-card p-8 text-center space-y-3">
        <p className="text-sm font-semibold text-[#D9534F]">{error}</p>
        <p className="text-xs text-[#70817E]">Sign in as an Administrator to access the control centre.</p>
      </div>
    );
  }

  if (!data) {
    return <div className="p-8 text-center text-sm text-[#70817E]">Sign in as an Administrator to access the control centre.</div>;
  }

  const k = data.kpis;
  const cards = [
    { label: "Total Users", subtitle: "Registered Patients", val: k.total_patients, href: "/admin/users", icon: Users, accent: "bg-[#EAF7F2] text-[#159B75]" },
    { label: "Total Pharmacy Owners", subtitle: "Registered Owners", val: k.total_pharmacy_owners, href: "/admin/owners", icon: Building2, accent: "bg-[#EAF7F2] text-[#159B75]" },
    { label: "Total Pharmacies", subtitle: "All Registered Pharmacies", val: k.registered_pharmacies, href: "/admin/pharmacies", icon: Store, accent: "bg-[#EAF7F2] text-[#159B75]" },
    { label: "Pending Verifications", subtitle: "Awaiting Admin Review", val: k.pending_pharmacy_verifications, href: "/admin/verifications", icon: Clock, accent: "bg-[#FEF6E7] text-[#B87A14]" },
    { label: "Approved Pharmacies", subtitle: "Verified & Live", val: k.approved_pharmacies ?? 0, href: "/admin/approved", icon: CheckCircle2, accent: "bg-[#EAF7F2] text-[#21865A]" },
    { label: "Rejected Applications", subtitle: "Requires Resubmission", val: k.rejected_pharmacies ?? 0, href: "/admin/rejected", icon: XCircle, accent: "bg-[#FCECEC] text-[#D9534F]" },
    { label: "Catalogue Medicines", subtitle: "Verified Formulations", val: k.total_medicines_in_catalogue, href: "/admin/catalogue", icon: Pill, accent: "bg-[#EAF7F2] text-[#159B75]" },
    { label: "AI OCR & System Monitor", subtitle: `${k.failed_ai_jobs} failed job(s)`, val: k.total_ai_jobs, href: "/admin/ai-monitoring", icon: BrainCircuit, accent: "bg-[#F6FAF9] text-[#123D46]" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46]">
            PHARMIQ Admin Control Centre
          </h1>
          <p className="text-sm text-[#70817E]">
            Live database overview across patients, pharmacy owners, verification queues, medicine catalogue, and telemetry.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-xl bg-[#EAF7F2] px-3.5 py-2 text-xs font-bold text-[#21865A]">
            API: {data.system_health.api_status.toUpperCase()} • DB: {data.system_health.database_status.toUpperCase()}
          </div>
          <button
            type="button"
            onClick={loadOverview}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-3 py-2 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9]"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Link
              key={c.label}
              href={c.href}
              className="pharmiq-card p-5 flex items-center justify-between hover:border-[#159B75]/45 hover:shadow-md transition group"
            >
              <div>
                <p className="text-xs font-semibold text-[#70817E]">{c.label}</p>
                <p className="font-heading text-2xl font-extrabold text-[#123D46] mt-1">{c.val}</p>
                <p className="text-[11px] text-[#70817E] mt-1 inline-flex items-center gap-1 group-hover:text-[#159B75]">
                  {c.subtitle} <ArrowRight className="w-3 h-3" />
                </p>
              </div>
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${c.accent}`}>
                <Icon className="w-5 h-5" />
              </div>
            </Link>
          );
        })}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Link href="/admin/verifications" className="pharmiq-card p-6 hover:border-[#159B75]/40 transition">
          <h2 className="font-heading font-bold text-[#123D46]">Pending Pharmacy Verifications →</h2>
          <p className="text-xs text-[#70817E] mt-1">
            Review uploaded drug licences manually and approve or reject applications.
          </p>
        </Link>
        <Link href="/admin/catalogue" className="pharmiq-card p-6 hover:border-[#159B75]/40 transition">
          <h2 className="font-heading font-bold text-[#123D46]">Medicine Catalogue Management →</h2>
          <p className="text-xs text-[#70817E] mt-1">
            Add, edit, search, or deactivate verified formulations and prevent duplicate entries.
          </p>
        </Link>
        <Link href="/admin/monitoring" className="pharmiq-card p-6 hover:border-[#159B75]/40 transition flex items-start justify-between gap-2">
          <div>
            <h2 className="font-heading font-bold text-[#123D46]">Platform & Audit Logs →</h2>
            <p className="text-xs text-[#70817E] mt-1">
              Inspect security audit trails, pharmacy sync modes, and system error events.
            </p>
          </div>
          <Activity className="w-5 h-5 text-[#159B75] shrink-0" />
        </Link>
      </div>
    </div>
  );
}
