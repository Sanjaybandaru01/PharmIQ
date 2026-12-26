"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Edit3, Plus, Search, Upload } from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface CsvImportDiagnostics {
  imported_or_updated?: number;
  parsed_rows: number;
  valid_rows: number;
  inserted_count: number;
  updated_count: number;
  rejected_count: number;
  rejected_rows: { row: number; brand: string; reason: string }[];
  commit_status: string;
}

export default function PharmacyInventoryPage() {
  const { showToast } = useToast();
  const [items, setItems] = useState<any[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [catalogue, setCatalogue] = useState<any[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [importingCsv, setImportingCsv] = useState(false);
  const [importReport, setImportReport] = useState<CsvImportDiagnostics | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [newForm, setNewForm] = useState({
    brand_id: "",
    available_quantity: "25",
    selling_price: "50",
    batch_number: "B26-01",
    expiry_date: "2028-06-30",
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQty, setEditQty] = useState("");
  const [editPrice, setEditPrice] = useState("");

  const loadInventory = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page_size: "200" });
      if (query.trim()) qs.set("q", query.trim());
      if (statusFilter) qs.set("stock_status", statusFilter);
      const res = await apiFetch<{ total: number; items: any[] }>(`/pharmacy/inventory?${qs.toString()}`);
      setItems(res.items || []);
      setTotalCount(res.total ?? (res.items || []).length);
      console.info("[PHARMIQ Inventory] Loaded items:", {
        total: res.total,
        returned: (res.items || []).length,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status !== 401 && err.status !== 403 && err.status !== 404) {
        showToast("Inventory load failed", err.message, "error");
      }
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter, showToast]);

  useEffect(() => {
    loadInventory();
    apiFetch<{ items: any[] }>("/medicines/catalogue", { skipAuth: true })
      .then((res) => setCatalogue(res.items))
      .catch(() => {});
  }, [loadInventory]);

  const handleSaveEdit = async (id: string) => {
    try {
      await apiFetch(`/pharmacy/inventory/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          available_quantity: Number(editQty),
          selling_price: Number(editPrice),
        }),
      });
      showToast("Inventory updated", "Quantity and price saved cleanly.", "success");
      setEditingId(null);
      loadInventory();
    } catch (err) {
      showToast("Update failed", err instanceof ApiError ? err.message : "Unable to update item.", "error");
    }
  };

  const handleToggleAvailability = async (item: any) => {
    try {
      await apiFetch(`/pharmacy/inventory/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_marked_unavailable: !item.is_marked_unavailable }),
      });
      showToast("Availability updated", "Inventory status updated.", "success");
      loadInventory();
    } catch (err) {
      showToast("Update failed", err instanceof ApiError ? err.message : "Unable to update status.", "error");
    }
  };

  const handleAddMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/pharmacy/inventory", {
        method: "POST",
        body: JSON.stringify({
          brand_id: newForm.brand_id,
          available_quantity: Number(newForm.available_quantity),
          selling_price: Number(newForm.selling_price),
          batch_number: newForm.batch_number,
          expiry_date: newForm.expiry_date,
        }),
      });
      showToast("Medicine added", "Inventory item created successfully.", "success");
      setAddOpen(false);
      loadInventory();
    } catch (err) {
      showToast("Add failed", err instanceof ApiError ? err.message : "Could not add item.", "error");
    }
  };

  const handleCsvImport = async (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    setImportingCsv(true);
    setImportReport(null);
    try {
      const res = await apiFetch<CsvImportDiagnostics & { errors: string[] }>("/pharmacy/inventory/import", {
        method: "POST",
        body: fd,
      });
      setImportReport(res);
      const importedTotal = res.imported_or_updated ?? res.inserted_count + res.updated_count;
      if (importedTotal <= 0) {
        showToast(
          "CSV Import Failed",
          "Zero records were inserted or updated. Check rejected rows below.",
          "error"
        );
        return;
      }
      showToast(
        "CSV Import Complete",
        `Inserted ${res.inserted_count}, updated ${res.updated_count} item(s).${
          res.rejected_count ? ` ${res.rejected_count} rejected.` : ""
        }`,
        res.rejected_count ? "warning" : "success"
      );
      await loadInventory();
      apiFetch<{ items: any[] }>("/medicines/catalogue", { skipAuth: true })
        .then((cat) => setCatalogue(cat.items || []))
        .catch(() => {});
    } catch (err) {
      if (err instanceof ApiError && err.details) {
        setImportReport(err.details as CsvImportDiagnostics);
      }
      showToast("Import failed", err instanceof ApiError ? err.message : "Invalid CSV.", "error");
    } finally {
      setImportingCsv(false);
    }
  };

  const allBrands = catalogue.flatMap((m) =>
    (m.brands || []).map((b: any) => ({
      id: b.id,
      label: `${b.brand_name} — ${m.display_name}`,
      mrp: b.mrp_reference_price,
    }))
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46]">
            Medicine Inventory
          </h1>
          <p className="text-sm text-[#70817E]">
            Add medicines, update stock quantities and selling prices—reflected immediately in patient searches.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <label className="cursor-pointer rounded-xl border border-[#123D46]/15 bg-white px-4 py-2.5 text-xs font-bold text-[#123D46] inline-flex items-center gap-1.5 hover:bg-[#EAF7F2]">
            <Upload className="w-4 h-4 text-[#159B75]" /> {importingCsv ? "Importing CSV..." : "Bulk CSV Import"}
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={importingCsv}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) handleCsvImport(f);
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => setAddOpen(!addOpen)}
            className="pharmiq-gradient-primary rounded-xl px-4 py-2.5 text-xs font-bold text-white inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Add Medicine
          </button>
        </div>
      </div>

      {addOpen && (
        <form onSubmit={handleAddMedicine} className="pharmiq-card p-5 grid gap-3 sm:grid-cols-5 items-end">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold mb-1">Verified Brand</label>
            <select
              required
              value={newForm.brand_id}
              onChange={(e) => {
                const b = allBrands.find((x) => x.id === e.target.value);
                setNewForm({
                  ...newForm,
                  brand_id: e.target.value,
                  selling_price: b ? String(b.mrp) : newForm.selling_price,
                });
              }}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs"
            >
              <option value="">Select medicine brand...</option>
              {allBrands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Quantity</label>
            <input
              type="number"
              min={0}
              required
              value={newForm.available_quantity}
              onChange={(e) => setNewForm({ ...newForm, available_quantity: e.target.value })}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Selling Price (₹)</label>
            <input
              type="number"
              min={0}
              step="0.5"
              required
              value={newForm.selling_price}
              onChange={(e) => setNewForm({ ...newForm, selling_price: e.target.value })}
              className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs"
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="flex-1 rounded-xl bg-[#159B75] px-4 py-2 text-xs font-bold text-white">
              Save
            </button>
          </div>
        </form>
      )}

      {importReport && (
        <div
          data-testid="csv-import-report"
          className={`pharmiq-card p-4 text-xs space-y-2 border ${
            (importReport.inserted_count || 0) + (importReport.updated_count || 0) === 0
              ? "border-[#D9534F]/40 bg-[#FDF3F2]"
              : "border-[#159B75]/30 bg-[#EAF7F2]/60"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-heading font-bold text-[#123D46]">
              CSV Import Summary ({importReport.commit_status})
            </span>
            <span className="font-medium text-[#172B2B]">
              Parsed: {importReport.parsed_rows} • Valid: {importReport.valid_rows} • Inserted:{" "}
              {importReport.inserted_count} • Updated: {importReport.updated_count} • Rejected:{" "}
              {importReport.rejected_count}
            </span>
          </div>
          {importReport.rejected_rows && importReport.rejected_rows.length > 0 && (
            <ul className="max-h-32 overflow-y-auto list-disc pl-5 text-[#D9534F] space-y-0.5">
              {importReport.rejected_rows.map((r, idx) => (
                <li key={idx}>
                  Row {r.row} ({r.brand || "Unknown"}): {r.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="pharmiq-card p-4 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex items-center gap-2 rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#70817E]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search inventory by brand, medicine, or composition..."
            className="w-full bg-transparent text-xs outline-none"
          />
        </div>
        <span className="text-xs font-semibold text-[#70817E]">
          Showing {items.length} of {totalCount} item(s)
        </span>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs font-medium"
        >
          <option value="">All Stock Statuses</option>
          <option value="IN_STOCK">In Stock</option>
          <option value="LOW_STOCK">Low Stock</option>
          <option value="OUT_OF_STOCK">Out of Stock</option>
          <option value="UNAVAILABLE">Unavailable</option>
        </select>
      </div>

      {/* Inventory Table */}
      <div className="pharmiq-card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#123D46]/10 bg-[#F6FAF9] text-[#70817E] uppercase">
            <tr>
              <th className="px-4 py-3">Brand & Medicine ID</th>
              <th className="px-4 py-3">Composition, Strength & Form</th>
              <th className="px-4 py-3">Available Qty</th>
              <th className="px-4 py-3">Price (₹)</th>
              <th className="px-4 py-3">Status & Updated</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#123D46]/8">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#70817E]">
                  Loading inventory...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#70817E]">
                  No inventory items match your filter.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const isEditing = editingId === item.id;
                return (
                  <tr key={item.id} className="hover:bg-[#F6FAF9]/60">
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#123D46]">{item.brand_name}</p>
                      <p className="text-[#70817E]">{item.medicine_name}</p>
                      <p className="font-mono text-[10px] text-[#70817E]">ID: {item.medicine_id.slice(0, 8)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{item.composition}</p>
                      <p className="text-[#70817E]">
                        {item.strength} • {item.dosage_form}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      {isEditing ? (
                        <input
                          type="number"
                          min={0}
                          value={editQty}
                          onChange={(e) => setEditQty(e.target.value)}
                          className="w-20 rounded-lg border border-[#159B75] bg-white px-2 py-1 text-xs"
                        />
                      ) : (
                        item.available_quantity
                      )}
                    </td>
                    <td className="px-4 py-3 font-bold text-[#123D46]">
                      {isEditing ? (
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          value={editPrice}
                          onChange={(e) => setEditPrice(e.target.value)}
                          className="w-24 rounded-lg border border-[#159B75] bg-white px-2 py-1 text-xs"
                        />
                      ) : (
                        `₹${item.selling_price.toFixed(2)}`
                      )}
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      <StatusBadge label={item.stock_status} />
                      <p className="text-[11px] text-[#70817E]">
                        {new Date(item.last_confirmed_at).toLocaleString()}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(item.id)}
                            className="rounded-lg bg-[#159B75] px-2.5 py-1 font-semibold text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-lg border border-[#123D46]/15 px-2.5 py-1 font-semibold text-[#70817E]"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(item.id);
                              setEditQty(String(item.available_quantity));
                              setEditPrice(String(item.selling_price));
                            }}
                            className="rounded-lg bg-[#EAF7F2] px-2.5 py-1 font-semibold text-[#159B75] inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleAvailability(item)}
                            className="rounded-lg border border-[#123D46]/15 px-2.5 py-1 font-semibold text-[#70817E] hover:text-[#D9534F]"
                          >
                            {item.is_marked_unavailable ? "Enable" : "Disable"}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
