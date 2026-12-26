"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, Eye, Printer, Receipt, Search, X } from "lucide-react";
import { API_BASE, apiFetch, getStoredTokens } from "@/lib/api";

export default function PharmacySalesHistoryPage() {
  const [sales, setSales] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedSale, setSelectedSale] = useState<any | null>(null);

  const loadSales = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set("q", q.trim());
      if (startDate) qs.set("start_date", startDate);
      if (endDate) qs.set("end_date", endDate);
      const res = await apiFetch<{ items: any[] }>(`/pharmacy/sales?${qs.toString()}`);
      setSales(res.items || []);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, [q, startDate, endDate]);

  useEffect(() => {
    loadSales();
  }, [loadSales]);

  const openBill = async (saleId: string, billNumber: string, download = false) => {
    const { access } = getStoredTokens();
    const res = await fetch(`${API_BASE}/pharmacy/sales/${saleId}/bill?format=html`, {
      headers: access ? { Authorization: `Bearer ${access}` } : {},
    });
    if (!res.ok) return;
    const html = await res.text();
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    if (download) {
      const a = document.createElement("a");
      a.href = url;
      a.download = `${billNumber}.html`;
      a.click();
    } else {
      const w = window.open(url, "_blank");
      if (w) w.addEventListener("load", () => w.print());
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46] flex items-center gap-2">
          <Receipt className="w-7 h-7 text-[#159B75]" /> Sales History
        </h1>
        <p className="text-sm text-[#70817E] mt-1">
          Actual completed pharmacy bills with immutable historical unit prices.
        </p>
      </div>

      {/* Filters */}
      <div className="pharmiq-card p-4 grid gap-3 sm:grid-cols-4 items-end text-xs">
        <div className="sm:col-span-2">
          <label className="block font-semibold text-[#70817E] mb-1">Search Bill #, Customer, or Contact</label>
          <div className="flex items-center gap-2 rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2">
            <Search className="w-4 h-4 text-[#70817E]" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="PIQ-..., customer name, or mobile..."
              className="w-full bg-transparent outline-none"
            />
          </div>
        </div>
        <div>
          <label className="block font-semibold text-[#70817E] mb-1">From Date</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
          />
        </div>
        <div>
          <label className="block font-semibold text-[#70817E] mb-1">To Date</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
          />
        </div>
      </div>

      {/* Sales Table */}
      <div className="pharmiq-card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#123D46]/10 bg-[#F6FAF9] text-[#70817E] uppercase">
            <tr>
              <th className="px-4 py-3">Bill Number</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Items / Units</th>
              <th className="px-4 py-3">Total Amount</th>
              <th className="px-4 py-3">Sale Date & Time</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#123D46]/8">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#70817E]">
                  Loading sales history...
                </td>
              </tr>
            ) : sales.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#70817E]">
                  No completed bills found for the selected filter.
                </td>
              </tr>
            ) : (
              sales.map((s) => {
                const dt = new Date(s.created_at);
                return (
                  <tr key={s.id} className="hover:bg-[#F6FAF9]/60">
                    <td className="px-4 py-3 font-mono font-bold text-[#123D46]">{s.bill_number}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#172B2B]">{s.customer_name}</p>
                      <p className="text-[#70817E]">{s.customer_contact || "Walk-in"}</p>
                    </td>
                    <td className="px-4 py-3">
                      {s.item_count} item(s) • {s.total_quantity} units
                    </td>
                    <td className="px-4 py-3 font-bold text-[#159B75]">₹{s.final_amount.toFixed(2)}</td>
                    <td className="px-4 py-3 text-[#70817E]">
                      {dt.toLocaleDateString()} • {dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => setSelectedSale(s)}
                        className="rounded-lg bg-[#EAF7F2] px-2.5 py-1 font-semibold text-[#159B75] inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" /> View
                      </button>
                      <button
                        type="button"
                        onClick={() => openBill(s.id, s.bill_number, false)}
                        className="rounded-lg border border-[#123D46]/15 px-2.5 py-1 font-semibold text-[#123D46] inline-flex items-center gap-1"
                      >
                        <Printer className="w-3 h-3" /> Print
                      </button>
                      <button
                        type="button"
                        onClick={() => openBill(s.id, s.bill_number, true)}
                        className="rounded-lg border border-[#123D46]/15 px-2.5 py-1 font-semibold text-[#123D46] inline-flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" /> Download
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Bill Detail Modal */}
      {selectedSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#123D46]/40 p-4">
          <div className="pharmiq-card max-w-xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
              <div>
                <h2 className="font-heading text-lg font-bold text-[#123D46]">{selectedSale.bill_number}</h2>
                <p className="text-xs text-[#70817E]">
                  {selectedSale.customer_name} • {selectedSale.customer_contact || "Walk-in"}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedSale(null)}>
                <X className="w-5 h-5 text-[#70817E]" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {selectedSale.items.map((it: any) => (
                <div key={it.id} className="flex justify-between rounded-xl bg-[#F6FAF9] p-3">
                  <div>
                    <p className="font-bold text-[#123D46]">{it.brand_name}</p>
                    <p className="text-[#70817E]">
                      {it.quantity} × ₹{it.unit_price.toFixed(2)} (Tax ₹{it.tax_amount.toFixed(2)})
                    </p>
                  </div>
                  <p className="font-bold text-[#123D46]">₹{it.line_total.toFixed(2)}</p>
                </div>
              ))}
            </div>
            <div className="border-t border-[#123D46]/10 pt-3 flex justify-between font-heading text-base font-extrabold text-[#123D46]">
              <span>Final Amount</span>
              <span className="text-[#159B75]">₹{selectedSale.final_amount.toFixed(2)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
