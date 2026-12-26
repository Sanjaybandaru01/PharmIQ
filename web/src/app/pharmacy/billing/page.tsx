"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Minus,
  Plus,
  Printer,
  ReceiptText,
  Search,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { API_BASE, apiFetch, ApiError, getStoredTokens } from "@/lib/api";

interface InventoryOption {
  id: string;
  medicine_id: string;
  medicine_name: string;
  brand_name: string;
  composition: string;
  strength: string;
  dosage_form: string;
  gst_rate_pct: number;
  available_quantity: number;
  selling_price: number;
  is_marked_unavailable: boolean;
}

interface BillLine {
  item: InventoryOption;
  quantity: number;
}

interface CompletedSale {
  id: string;
  bill_number: string;
  pharmacy_name: string;
  customer_name: string;
  customer_contact: string | null;
  total_quantity: number;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  final_amount: number;
  created_at: string;
  items: {
    id: string;
    medicine_name: string;
    brand_name: string;
    strength: string;
    quantity: number;
    unit_price: number;
    tax_rate_pct: number;
    tax_amount: number;
    line_total: number;
  }[];
}

export default function PharmacyBillingPage() {
  const { showToast } = useToast();

  const [inventory, setInventory] = useState<InventoryOption[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loadingInv, setLoadingInv] = useState(true);

  // Customer details (left top + mirrored on right summary)
  const [customerName, setCustomerName] = useState("");
  const [customerContact, setCustomerContact] = useState("");
  const [walkIn, setWalkIn] = useState(false);

  // Pending selection + Add to Bill checkbox workflow
  const [pendingItem, setPendingItem] = useState<InventoryOption | null>(null);
  const [pendingQty, setPendingQty] = useState<string>("1");
  const [pendingChecked, setPendingChecked] = useState(false);

  // Right-side live bill items
  const [cart, setCart] = useState<BillLine[]>([]);
  const [discountPct, setDiscountPct] = useState("0");
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `key-${Date.now()}`
  );
  const [submitting, setSubmitting] = useState(false);
  const [completedSale, setCompletedSale] = useState<CompletedSale | null>(null);

  const loadInventory = useCallback(async () => {
    setLoadingInv(true);
    try {
      const res = await apiFetch<{ items: InventoryOption[] }>("/pharmacy/inventory?page_size=100");
      setInventory(res.items || []);
    } catch {
      // handled gracefully when unauthenticated
    } finally {
      setLoadingInv(false);
    }
  }, []);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  // Show only medicines in this pharmacy's inventory matching search
  const suggestions = useMemo(() => {
    const availableItems = inventory.filter(
      (item) => !item.is_marked_unavailable && item.available_quantity > 0
    );
    const q = searchQuery.trim().toLowerCase();
    if (!q) return availableItems.slice(0, 8);
    return availableItems.filter((item) =>
      `${item.medicine_name} ${item.brand_name} ${item.composition}`.toLowerCase().includes(q)
    );
  }, [inventory, searchQuery]);

  const parsedPendingQty = Number(pendingQty);
  const existingInCartQty = pendingItem
    ? cart.find((c) => c.item.id === pendingItem.id)?.quantity || 0
    : 0;
  const maxAddableForPending = pendingItem
    ? Math.max(0, pendingItem.available_quantity - existingInCartQty)
    : 0;

  const pendingStockError = useMemo(() => {
    if (!pendingItem) return null;
    if (!Number.isFinite(parsedPendingQty) || parsedPendingQty <= 0) {
      return "Enter a valid quantity greater than 0.";
    }
    if (parsedPendingQty + existingInCartQty > pendingItem.available_quantity) {
      return `Insufficient stock. Only ${pendingItem.available_quantity} units are available.`;
    }
    return null;
  }, [pendingItem, parsedPendingQty, existingInCartQty]);

  const handleSelectSuggestion = (inv: InventoryOption) => {
    setPendingItem(inv);
    setPendingQty("1");
    setPendingChecked(false);
  };

  const handleCancelPending = () => {
    setPendingItem(null);
    setPendingQty("1");
    setPendingChecked(false);
  };

  const handleAddToBillCheckbox = (checked: boolean) => {
    setPendingChecked(checked);
    if (!checked || !pendingItem) return;

    if (pendingStockError) {
      showToast("Invalid quantity", pendingStockError, "warning");
      setPendingChecked(false);
      return;
    }

    const qtyToAdd = Math.floor(parsedPendingQty);
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.item.id === pendingItem.id);
      if (idx >= 0) {
        // Combine quantities cleanly instead of creating duplicate entries
        return prev.map((l, i) =>
          i === idx ? { ...l, quantity: l.quantity + qtyToAdd } : l
        );
      }
      return [...prev, { item: pendingItem, quantity: qtyToAdd }];
    });

    // Reset search and pending selection so owner can search & add another medicine
    setSearchQuery("");
    setPendingItem(null);
    setPendingQty("1");
    setPendingChecked(false);
  };

  const updateLineQty = (invId: string, rawQty: number) => {
    if (!Number.isFinite(rawQty) || rawQty < 1) return;
    setCart((prev) =>
      prev.map((line) => {
        if (line.item.id !== invId) return line;
        if (rawQty > line.item.available_quantity) {
          showToast(
            "Insufficient stock",
            `Insufficient stock. Only ${line.item.available_quantity} units are available.`,
            "warning"
          );
          return { ...line, quantity: line.item.available_quantity };
        }
        return { ...line, quantity: Math.floor(rawQty) };
      })
    );
  };

  const removeLine = (invId: string) => {
    setCart((prev) => prev.filter((l) => l.item.id !== invId));
  };

  // Live preview totals (authoritative totals are always calculated server-side)
  const preview = useMemo(() => {
    const totalQty = cart.reduce((acc, l) => acc + l.quantity, 0);
    const subtotal = cart.reduce((acc, l) => acc + l.item.selling_price * l.quantity, 0);
    const discPct = Math.min(100, Math.max(0, Number(discountPct) || 0));
    const discountAmount = subtotal * (discPct / 100);
    const taxableRatio = subtotal > 0 ? (subtotal - discountAmount) / subtotal : 1;
    const taxAmount = cart.reduce(
      (acc, l) =>
        acc + l.item.selling_price * l.quantity * taxableRatio * ((l.item.gst_rate_pct || 0) / 100),
      0
    );
    const finalAmount = Math.max(0, subtotal - discountAmount + taxAmount);
    return {
      totalQty,
      subtotal: Number(subtotal.toFixed(2)),
      discountAmount: Number(discountAmount.toFixed(2)),
      taxAmount: Number(taxAmount.toFixed(2)),
      finalAmount: Number(finalAmount.toFixed(2)),
    };
  }, [cart, discountPct]);

  const displayedCustomerName = walkIn
    ? "Walk-in Customer"
    : customerName.trim() || "Walk-in Customer";
  const displayedCustomerContact = walkIn
    ? "Not provided"
    : customerContact.trim() || "Not provided";

  const handleGenerateBill = async () => {
    if (cart.length === 0) {
      showToast("No medicines added", "Add at least one medicine to generate a bill.", "warning");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string; sale: CompletedSale }>("/pharmacy/sales", {
        method: "POST",
        body: JSON.stringify({
          customer_name: displayedCustomerName,
          customer_contact: walkIn ? null : customerContact.trim() || null,
          discount_pct: Math.min(100, Math.max(0, Number(discountPct) || 0)),
          idempotency_key: idempotencyKey,
          items: cart.map((l) => ({
            inventory_item_id: l.item.id,
            quantity: l.quantity,
          })),
        }),
      });
      setCompletedSale(res.sale);
      showToast(
        "Bill generated successfully.",
        `Bill ${res.sale.bill_number} saved and inventory updated.`,
        "success"
      );
      await loadInventory();
    } catch (err) {
      showToast(
        "Bill generation failed",
        err instanceof ApiError ? err.message : "Could not generate bill.",
        "error"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const startNewSale = () => {
    setCompletedSale(null);
    setCart([]);
    setCustomerName("");
    setCustomerContact("");
    setWalkIn(false);
    setDiscountPct("0");
    setSearchQuery("");
    handleCancelPending();
    setIdempotencyKey(
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `key-${Date.now()}`
    );
  };

  const openHtmlBill = async (saleId: string, download = false) => {
    const { access } = getStoredTokens();
    const res = await fetch(`${API_BASE}/pharmacy/sales/${saleId}/bill?format=html`, {
      headers: access ? { Authorization: `Bearer ${access}` } : {},
    });
    if (!res.ok) return;
    const html = await res.text();
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    if (download) {
      const a = document.createElement("a");
      a.href = url;
      a.download = `${completedSale?.bill_number || "bill"}.html`;
      a.click();
    } else {
      const win = window.open(url, "_blank");
      if (win) {
        win.addEventListener("load", () => win.print());
      }
    }
  };

  if (completedSale) {
    return (
      <div className="pharmiq-card p-6 sm:p-8 space-y-6 max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#123D46]/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#EAF7F2] text-[#21865A] flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-heading text-xl font-extrabold text-[#123D46]">
                Bill generated successfully.
              </h1>
              <p className="text-xs text-[#70817E]">
                Bill No: <strong className="font-mono text-[#123D46]">{completedSale.bill_number}</strong> •{" "}
                {new Date(completedSale.created_at).toLocaleString()}
              </p>
            </div>
          </div>
          <span className="rounded-full bg-[#EAF7F2] px-3 py-1 text-xs font-bold text-[#21865A]">
            Inventory Updated
          </span>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 rounded-xl bg-[#F6FAF9] p-4 text-xs">
          <div>
            <span className="text-[#70817E]">CUSTOMER:</span>{" "}
            <strong className="text-[#123D46]">{completedSale.customer_name}</strong>
          </div>
          <div>
            <span className="text-[#70817E]">CONTACT:</span>{" "}
            <strong className="text-[#123D46]">
              {completedSale.customer_contact || "Walk-in / Not provided"}
            </strong>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#123D46]/10 text-[#70817E] uppercase">
              <tr>
                <th className="py-2">Medicine</th>
                <th className="py-2">Qty</th>
                <th className="py-2">Unit Price</th>
                <th className="py-2">Tax</th>
                <th className="py-2 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#123D46]/8">
              {completedSale.items.map((it) => (
                <tr key={it.id}>
                  <td className="py-2.5">
                    <p className="font-bold text-[#123D46]">{it.brand_name}</p>
                    <p className="text-[#70817E]">
                      {it.medicine_name} ({it.strength})
                    </p>
                  </td>
                  <td className="py-2.5 font-semibold">{it.quantity}</td>
                  <td className="py-2.5">₹{it.unit_price.toFixed(2)}</td>
                  <td className="py-2.5 text-[#70817E]">
                    ₹{it.tax_amount.toFixed(2)} ({it.tax_rate_pct}%)
                  </td>
                  <td className="py-2.5 text-right font-bold text-[#123D46]">
                    ₹{it.line_total.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="border-t border-[#123D46]/10 pt-4 space-y-1.5 text-sm max-w-xs ml-auto">
          <div className="flex justify-between text-xs text-[#70817E]">
            <span>Subtotal ({completedSale.total_quantity} units)</span>
            <span>₹{completedSale.subtotal.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-xs text-[#70817E]">
            <span>Discount</span>
            <span>- ₹{completedSale.discount_amount.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-xs text-[#70817E]">
            <span>Tax (Verified GST)</span>
            <span>₹{completedSale.tax_amount.toFixed(2)}</span>
          </div>
          <div className="flex justify-between font-heading text-xl font-extrabold text-[#123D46] pt-2 border-t border-[#123D46]/10">
            <span>Final Amount</span>
            <span className="text-[#159B75]">₹{completedSale.final_amount.toFixed(2)}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={startNewSale}
            className="pharmiq-gradient-primary rounded-xl px-5 py-2.5 text-xs font-bold text-white inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> New Sale
          </button>
          <button
            type="button"
            onClick={() => openHtmlBill(completedSale.id, false)}
            className="rounded-xl border border-[#123D46]/15 bg-white px-4 py-2.5 text-xs font-bold text-[#123D46] hover:bg-[#EAF7F2] inline-flex items-center gap-1.5"
          >
            <Printer className="w-4 h-4 text-[#159B75]" /> Print / View Bill
          </button>
          <button
            type="button"
            onClick={() => openHtmlBill(completedSale.id, true)}
            className="rounded-xl border border-[#123D46]/15 bg-white px-4 py-2.5 text-xs font-bold text-[#123D46] hover:bg-[#EAF7F2] inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-[#159B75]" /> Download Bill
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46] flex items-center gap-2.5">
          <ReceiptText className="w-7 h-7 text-[#159B75]" /> Billing / New Bill
        </h1>
        <p className="text-sm text-[#70817E] mt-1">
          Search medicines from inventory, enter quantity, tick Add to Bill, and click Generate Bill to complete the sale.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* LEFT COLUMN: Customer Details & Medicine Search + Checkbox Selection */}
        <div className="lg:col-span-7 space-y-5">
          {/* Customer Details: Name first, Contact Number beside it */}
          <div className="pharmiq-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-heading text-sm font-bold text-[#123D46]">Customer Details</h2>
              <button
                type="button"
                onClick={() => {
                  const nextWalkIn = !walkIn;
                  setWalkIn(nextWalkIn);
                  if (nextWalkIn) {
                    setCustomerName("");
                    setCustomerContact("");
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold border transition ${
                  walkIn
                    ? "bg-[#EAF7F2] border-[#159B75] text-[#159B75]"
                    : "bg-[#F6FAF9] border-[#123D46]/15 text-[#70817E]"
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" /> Walk-in Customer
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div>
                <label htmlFor="billing-customer-name" className="block font-semibold text-[#70817E] mb-1">
                  Customer Name
                </label>
                <input
                  id="billing-customer-name"
                  type="text"
                  disabled={walkIn}
                  value={walkIn ? "Walk-in Customer" : customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Enter customer name (or Walk-in)"
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 outline-none focus:border-[#159B75] focus:bg-white disabled:opacity-60"
                />
              </div>
              <div>
                <label htmlFor="billing-customer-contact" className="block font-semibold text-[#70817E] mb-1">
                  Contact Number
                </label>
                <input
                  id="billing-customer-contact"
                  type="tel"
                  disabled={walkIn}
                  value={customerContact}
                  onChange={(e) => setCustomerContact(e.target.value)}
                  placeholder="e.g. 98XXXXXXXX"
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 outline-none focus:border-[#159B75] focus:bg-white disabled:opacity-60"
                />
              </div>
            </div>
          </div>

          {/* Medicine Search + Suggestions + Selected Quantity & Add to Bill Checkbox */}
          <div className="pharmiq-card p-5 space-y-4">
            <div>
              <label htmlFor="billing-medicine-search" className="block text-xs font-semibold text-[#70817E] mb-1.5">
                Search Medicine
              </label>
              <div className="flex items-center gap-2 rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3.5 py-2.5 focus-within:border-[#159B75] focus-within:bg-white">
                <Search className="w-4 h-4 text-[#70817E]" />
                <input
                  id="billing-medicine-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search medicine name, brand, or composition..."
                  className="w-full bg-transparent text-sm outline-none"
                />
              </div>
            </div>

            {/* Selected Medicine Confirmation Box (Step 3-6 of Checkbox Selection) */}
            {pendingItem && (
              <div className="rounded-2xl border border-[#159B75] bg-[#EAF7F2]/60 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-heading text-sm font-bold text-[#123D46]">
                      {pendingItem.medicine_name}
                    </p>
                    <p className="text-xs text-[#70817E]">
                      Brand: <strong className="text-[#172B2B]">{pendingItem.brand_name}</strong> • Strength:{" "}
                      <strong className="text-[#172B2B]">{pendingItem.strength}</strong>
                    </p>
                    <p className="text-xs text-[#159B75] font-semibold mt-1">
                      Available Stock: {pendingItem.available_quantity} units
                      {existingInCartQty > 0 ? ` (${existingInCartQty} already in bill)` : ""} • Unit Price: ₹
                      {pendingItem.selling_price.toFixed(2)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelPending}
                    className="rounded-lg p-1 text-[#70817E] hover:text-[#D9534F]"
                    aria-label="Cancel selection"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#159B75]/20">
                  <div className="flex items-center gap-2 text-xs">
                    <label htmlFor="pending-medicine-qty" className="font-semibold text-[#123D46]">
                      Quantity:
                    </label>
                    <input
                      id="pending-medicine-qty"
                      type="number"
                      min={1}
                      max={Math.max(1, maxAddableForPending)}
                      value={pendingQty}
                      onChange={(e) => {
                        setPendingQty(e.target.value);
                        setPendingChecked(false);
                      }}
                      className="w-20 rounded-xl border border-[#123D46]/20 bg-white px-3 py-1.5 text-sm font-bold text-center outline-none focus:border-[#159B75]"
                    />
                  </div>

                  <label className="inline-flex items-center gap-2.5 rounded-xl bg-white border border-[#159B75]/40 px-4 py-2 text-xs font-bold text-[#123D46] cursor-pointer select-none hover:bg-[#F6FAF9]">
                    <input
                      type="checkbox"
                      checked={pendingChecked}
                      disabled={Boolean(pendingStockError)}
                      onChange={(e) => handleAddToBillCheckbox(e.target.checked)}
                      className="h-4 w-4 rounded accent-[#159B75]"
                    />
                    Add to Bill
                  </label>
                </div>

                {pendingStockError && (
                  <p className="text-xs font-semibold text-[#D9534F] flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {pendingStockError}
                  </p>
                )}
              </div>
            )}

            {/* Real Inventory Suggestions */}
            {loadingInv ? (
              <p className="text-xs text-[#70817E] py-4 text-center">Loading pharmacy inventory...</p>
            ) : suggestions.length === 0 ? (
              <p className="text-xs text-[#70817E] py-4 text-center">
                No matching in-stock medicines found in your pharmacy inventory.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {suggestions.map((inv) => {
                  const isSelected = pendingItem?.id === inv.id;
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => handleSelectSuggestion(inv)}
                      className={`w-full text-left rounded-xl border p-3 flex items-center justify-between gap-3 transition ${
                        isSelected
                          ? "border-[#159B75] bg-[#EAF7F2]/60"
                          : "border-[#123D46]/10 bg-[#F6FAF9] hover:border-[#159B75]/50 hover:bg-white"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-[#123D46] truncate">{inv.medicine_name}</p>
                        <p className="text-xs text-[#70817E] truncate">
                          Brand: <span className="font-medium text-[#172B2B]">{inv.brand_name}</span> • Strength:{" "}
                          <span className="font-medium text-[#172B2B]">{inv.strength}</span>
                        </p>
                      </div>
                      <div className="text-right shrink-0 text-xs">
                        <p className="font-bold text-[#159B75]">₹{inv.selling_price.toFixed(2)} / unit</p>
                        <p className="text-[#70817E]">Stock: {inv.available_quantity}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Live Bill Summary */}
        <div className="lg:col-span-5 pharmiq-card p-5 space-y-4 sticky top-20">
          <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
            <h2 className="font-heading text-base font-bold text-[#123D46]">Live Bill Summary</h2>
            <span className="text-xs font-semibold text-[#70817E]">{preview.totalQty} units</span>
          </div>

          {/* 1. Customer details */}
          <div className="rounded-xl bg-[#F6FAF9] border border-[#123D46]/8 p-3.5 text-xs space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#70817E]">Customer Details</p>
            <p className="text-[#172B2B]">
              Name: <strong className="text-[#123D46]">{displayedCustomerName}</strong>
            </p>
            <p className="text-[#172B2B]">
              Contact: <strong className="text-[#123D46]">{displayedCustomerContact}</strong>
            </p>
          </div>

          {/* 2. Medicines added */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#70817E]">
              Medicines Added ({cart.length})
            </p>
            {cart.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#123D46]/15 py-8 text-center text-xs text-[#70817E]">
                Select a medicine on the left, enter quantity, and tick Add to Bill.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {cart.map(({ item, quantity }) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[#123D46]/10 bg-[#F6FAF9] p-3 text-xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-[#123D46]">{item.medicine_name}</p>
                        <p className="text-[#70817E]">
                          {item.brand_name} • {item.strength}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeLine(item.id)}
                        className="text-[#70817E] hover:text-[#D9534F]"
                        aria-label={`Remove ${item.brand_name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateLineQty(item.id, quantity - 1)}
                          className="rounded-lg border border-[#123D46]/15 bg-white p-1"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={item.available_quantity}
                          value={quantity}
                          onChange={(e) => updateLineQty(item.id, Number(e.target.value))}
                          aria-label={`Quantity for ${item.brand_name}`}
                          className="w-12 rounded-lg border border-[#123D46]/15 bg-white py-1 text-center font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => updateLineQty(item.id, quantity + 1)}
                          className="rounded-lg border border-[#123D46]/15 bg-white p-1"
                          aria-label="Increase quantity"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <span className="text-[#70817E] ml-1">× ₹{item.selling_price.toFixed(2)}</span>
                      </div>
                      <span className="font-bold text-[#123D46]">
                        ₹{(item.selling_price * quantity).toFixed(2)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Bill total */}
          <div className="border-t border-[#123D46]/10 pt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#70817E]">Discount (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={discountPct}
                onChange={(e) => setDiscountPct(e.target.value)}
                aria-label="Discount percentage"
                className="w-20 rounded-lg border border-[#123D46]/15 bg-[#F6FAF9] px-2 py-1 text-right font-semibold"
              />
            </div>
            <div className="flex justify-between text-[#70817E]">
              <span>Subtotal</span>
              <span>₹{preview.subtotal.toFixed(2)}</span>
            </div>
            {preview.discountAmount > 0 && (
              <div className="flex justify-between text-[#70817E]">
                <span>Discount</span>
                <span>- ₹{preview.discountAmount.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-[#70817E]">
              <span>Applicable Tax (GST)</span>
              <span>₹{preview.taxAmount.toFixed(2)}</span>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-[#EAF7F2] p-3.5 mt-2">
              <span className="font-heading text-sm font-bold text-[#123D46]">Final Total Amount</span>
              <span className="font-heading text-2xl font-extrabold text-[#159B75]">
                ₹{preview.finalAmount.toFixed(2)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting || cart.length === 0}
            onClick={handleGenerateBill}
            className="w-full pharmiq-gradient-primary rounded-xl py-3.5 text-sm font-bold text-white shadow-md hover:opacity-95 disabled:opacity-50 transition"
          >
            {submitting ? "Generating Bill..." : "Generate Bill"}
          </button>
        </div>
      </div>
    </div>
  );
}
