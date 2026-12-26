"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Clock,
  IndianRupee,
  PackageX,
  Plus,
  Receipt,
  ReceiptText,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SkeletonCard } from "@/components/ui/SkeletonCard";

export default function PharmacyDashboardPage() {
  const [data, setData] = useState<any>(null);
  const [notRegistered, setNotRegistered] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [resubmitting, setResubmitting] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadDashboard = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await apiFetch("/pharmacy/dashboard");
      setData(res);
      setNotRegistered(false);
      setErrorMsg(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === "PHARMACY_NOT_REGISTERED") {
        setNotRegistered(true);
      } else if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setErrorMsg(null);
      } else {
        setErrorMsg(err instanceof ApiError ? err.message : "Unable to load pharmacy dashboard.");
      }
    } finally {
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(false);
  }, [loadDashboard]);

  const vStatus = String(data?.pharmacy?.verification_status || "PENDING").toUpperCase();

  useEffect(() => {
    if (!data?.pharmacy) return;
    const handleFocus = () => loadDashboard(false);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") loadDashboard(false);
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    let timer: ReturnType<typeof setInterval> | null = null;
    if (vStatus === "PENDING" || vStatus === "SUSPENDED") {
      timer = setInterval(() => {
        loadDashboard(false);
      }, 5000);
    }
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (timer) clearInterval(timer);
    };
  }, [data?.pharmacy?.id, vStatus, loadDashboard]);

  const handleResubmit = async () => {
    setResubmitting(true);
    setStatusFeedback(null);
    try {
      await apiFetch("/pharmacy/resubmit", {
        method: "PUT",
        body: JSON.stringify({}),
      });
      setStatusFeedback({
        type: "success",
        text: "Application resubmitted. Status is now PENDING admin review.",
      });
      await loadDashboard(false);
    } catch (err) {
      setStatusFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Unable to resubmit application.",
      });
    } finally {
      setResubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="grid gap-4 md:grid-cols-3">
        <SkeletonCard rows={2} />
        <SkeletonCard rows={2} />
        <SkeletonCard rows={2} />
      </div>
    );
  }

  if (notRegistered) {
    return (
      <div className="pharmiq-card p-8 text-center space-y-4">
        <h1 className="font-heading text-2xl font-bold text-[#123D46]">Complete Pharmacy Registration</h1>
        <p className="text-sm text-[#70817E]">
          Your owner account does not have a pharmacy profile yet. Submit your licence and address to get verified.
        </p>
        <Link
          href="/pharmacy/register"
          className="inline-flex items-center gap-2 pharmiq-gradient-primary rounded-xl px-5 py-3 text-sm font-bold text-white"
        >
          <Plus className="w-4 h-4" /> Register Pharmacy
        </Link>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="pharmiq-card p-8 text-center space-y-3">
        <p className="text-sm font-semibold text-[#D9534F]">{errorMsg}</p>
        <button
          type="button"
          onClick={() => loadDashboard(true)}
          className="rounded-xl bg-[#159B75] px-4 py-2 text-xs font-bold text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) {
    return <div className="p-8 text-center text-sm text-[#70817E]">Sign in as a Pharmacy Owner to view this dashboard.</div>;
  }

  const m = data.metrics;
  const expiringAlerts: any[] = data.expiring_alerts || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-heading text-2xl font-extrabold text-[#123D46]">
              {data.pharmacy.name}
            </h1>
            <StatusBadge label={vStatus} />
          </div>
          <p className="text-xs text-[#70817E] mt-1">
            Stock Sync Mode: {data.pharmacy.stock_freshness_mode.replaceAll("_", " ")} •{" "}
            {m.fresh_inventory_items} of {m.total_inventory_items} items freshly updated
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadDashboard(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-3.5 py-2 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9] disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
          Refresh Status
        </button>
      </div>

      {statusFeedback && (
        <div
          className={`rounded-2xl border p-4 text-xs font-medium ${
            statusFeedback.type === "success"
              ? "border-[#21865A]/30 bg-[#EAF7F2] text-[#21865A]"
              : "border-[#D9534F]/30 bg-[#FCECEC] text-[#D9534F]"
          }`}
        >
          {statusFeedback.text}
        </div>
      )}

      {vStatus === "APPROVED" && (
        <div className="rounded-2xl border border-[#21865A]/30 bg-[#EAF7F2] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#123D46]">
          <div className="flex items-center gap-2 font-semibold text-[#21865A]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Approved & Verified — Your pharmacy inventory is live for patient discovery, billing, and analytics.
            </span>
          </div>
          {data.pharmacy.verified_at && (
            <span className="text-[#70817E]">
              Verified on {new Date(data.pharmacy.verified_at).toLocaleDateString()}
            </span>
          )}
        </div>
      )}

      {vStatus === "PENDING" && (
        <div className="rounded-2xl border border-[#E6A23C]/40 bg-[#FEF6E7] p-4 flex items-start gap-3 text-xs text-[#B87A14]">
          <Clock className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-sm">Waiting for Admin Approval</p>
            <p className="mt-0.5 font-medium">
              Your pharmacy registration is pending admin verification. Once approved by an administrator, this status updates automatically and inventory will appear in patient searches.
            </p>
          </div>
        </div>
      )}

      {vStatus === "REJECTED" && (
        <div className="rounded-2xl border border-[#D9534F]/40 bg-[#FCECEC] p-4 flex flex-wrap items-start justify-between gap-4 text-xs text-[#D9534F]">
          <div className="flex items-start gap-3">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-sm">Application Rejected</p>
              <p className="mt-0.5 font-medium text-[#172B2B]">
                Reason: {data.pharmacy.rejection_reason || "No rejection reason provided."}
              </p>
              <p className="mt-1 text-[#70817E]">
                Update your pharmacy profile or settings if needed, then resubmit for admin verification.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResubmit}
            disabled={resubmitting}
            className="rounded-xl bg-[#D9534F] px-4 py-2 text-xs font-bold text-white hover:bg-[#c0423e] disabled:opacity-60 shrink-0"
          >
            {resubmitting ? "Resubmitting..." : "Resubmit Application"}
          </button>
        </div>
      )}

      {vStatus === "SUSPENDED" && (
        <div className="rounded-2xl border border-[#E6A23C]/40 bg-[#FEF6E7] p-4 flex items-start gap-3 text-xs text-[#B87A14]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-sm">Pharmacy Suspended</p>
            <p className="mt-0.5 font-medium">
              {data.pharmacy.rejection_reason || "Contact PHARMIQ support or admin for account reinstatement."}
            </p>
          </div>
        </div>
      )}

      {/* Top New Bill Quick Action Card (unlocked once APPROVED) */}
      {vStatus === "APPROVED" ? (
        <Link
          href="/pharmacy/billing"
          className="pharmiq-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-[#159B75]/30 bg-[#EAF7F2]/60 hover:border-[#159B75] hover:shadow-md transition group"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl pharmiq-gradient-primary text-white flex items-center justify-center shrink-0">
              <ReceiptText className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-heading text-lg font-extrabold text-[#123D46]">New Bill</h2>
              <p className="text-xs text-[#70817E]">
                Create a customer bill, automatically deduct sold stock, and record the sale transaction.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-2 rounded-xl bg-[#159B75] px-5 py-2.5 text-sm font-bold text-white group-hover:bg-[#128363] transition shrink-0">
            Open New Bill <ArrowRight className="w-4 h-4" />
          </span>
        </Link>
      ) : (
        <div className="pharmiq-card p-5 border-[#123D46]/10 bg-[#F6FAF9] flex flex-wrap items-center justify-between gap-3 text-xs text-[#70817E]">
          <span>
            Billing and public inventory listing unlock automatically once your pharmacy verification status is APPROVED.
          </span>
          <Link href="/pharmacy/settings" className="font-semibold text-[#159B75] hover:underline">
            Review Pharmacy Settings →
          </Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[
          { label: "Today's Sales", val: `₹${Number(m.today_sales_amount || 0).toFixed(2)}`, icon: IndianRupee },
          { label: "Today's Bills Generated", val: m.today_bills_count ?? 0, icon: Receipt },
          { label: "Total Inventory Items", val: m.total_inventory_items, icon: Boxes },
          { label: "Units Sold Today", val: m.today_units_sold ?? 0, icon: ReceiptText },
          { label: "Low-Stock Alerts", val: m.low_stock_medicines, icon: AlertTriangle },
          { label: "Out-of-Stock Items", val: m.out_of_stock_medicines, icon: PackageX },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="pharmiq-card p-5 flex items-center justify-between">
              <div>
                <p className="text-xs text-[#70817E] font-medium">{k.label}</p>
                <p className="font-heading text-2xl font-extrabold text-[#123D46] mt-1">{k.val}</p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-[#EAF7F2] text-[#159B75] flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      <div className="pharmiq-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-base font-bold text-[#123D46]">Low-Stock & Out-of-Stock Alerts</h2>
          <Link href="/pharmacy/inventory" className="text-xs font-semibold text-[#159B75] hover:underline">
            Manage Inventory →
          </Link>
        </div>
        {data.low_stock_alerts.length === 0 ? (
          <p className="text-sm text-[#70817E]">All inventory items are adequately stocked.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {data.low_stock_alerts.map((item: any) => (
              <div key={item.id} className="rounded-xl bg-[#F6FAF9] border border-[#123D46]/8 p-4 flex items-center justify-between">
                <div>
                  <p className="font-bold text-sm text-[#123D46]">{item.brand_name}</p>
                  <p className="text-xs text-[#70817E]">{item.medicine_name}</p>
                </div>
                <div className="text-right space-y-1">
                  <StatusBadge label={item.stock_status} />
                  <p className="text-xs font-semibold text-[#172B2B]">Qty: {item.available_quantity}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="pharmiq-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-base font-bold text-[#123D46]">
            Expired & Expiring-Soon Medicine Alerts
          </h2>
          <Link href="/pharmacy/inventory" className="text-xs font-semibold text-[#159B75] hover:underline">
            Review Batches →
          </Link>
        </div>
        {expiringAlerts.length === 0 ? (
          <p className="text-sm text-[#70817E]">No expired or 30-day expiring medicine batches found.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {expiringAlerts.map((b: any) => (
              <div
                key={b.batch_id}
                className={`rounded-xl border p-4 flex items-center justify-between ${
                  b.is_expired ? "bg-[#FCECEC]/70 border-[#D9534F]/30" : "bg-[#FEF6E7]/70 border-[#E6A23C]/30"
                }`}
              >
                <div>
                  <p className="font-bold text-sm text-[#123D46]">{b.brand_name}</p>
                  <p className="text-xs text-[#70817E]">
                    {b.medicine_name} • Batch {b.batch_number}
                  </p>
                </div>
                <div className="text-right space-y-1">
                  <StatusBadge label={b.is_expired ? "EXPIRED" : "EXPIRING_SOON"} />
                  <p className="text-xs font-semibold text-[#172B2B]">
                    Exp: {b.expiry_date} (Qty: {b.quantity})
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
