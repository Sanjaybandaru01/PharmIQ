"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Edit3, Pill, Plus, Search, Trash2, X } from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";

const PAGE_SIZE = 20;

export default function AdminCataloguePage() {
  const { showToast } = useToast();
  const [meds, setMeds] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    generic_name: "",
    display_name: "",
    dosage_form: "Tablet",
    route: "Oral",
    release_mechanism: "Immediate Release",
    strength_summary: "500 mg",
    ingredient_name: "",
    strength_value: "500",
    strength_unit: "mg",
    initial_brand_name: "",
    manufacturer_name: "",
    mrp_reference_price: "120",
  });

  const [editingMed, setEditingMed] = useState<any | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<any | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        page_size: String(PAGE_SIZE),
      });
      if (search.trim()) qs.set("q", search.trim());
      if (statusFilter) qs.set("verification_status", statusFilter);
      const res = await apiFetch<{ total: number; items: any[] }>(`/admin/medicines?${qs.toString()}`);
      setMeds(res.items || []);
      setTotal(res.total ?? 0);
    } catch {
      // handled cleanly
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/admin/medicines", {
        method: "POST",
        body: JSON.stringify({
          generic_name: form.generic_name,
          display_name: form.display_name,
          dosage_form: form.dosage_form,
          route: form.route,
          release_mechanism: form.release_mechanism,
          strength_summary: form.strength_summary,
          ingredients: [
            {
              ingredient_name: form.ingredient_name || form.generic_name,
              strength_value: Number(form.strength_value),
              strength_unit: form.strength_unit,
            },
          ],
          initial_brand_name: form.initial_brand_name || undefined,
          manufacturer_name: form.manufacturer_name || undefined,
          mrp_reference_price: Number(form.mrp_reference_price),
        }),
      });
      showToast("Formulation added", "Verified medicine added to catalogue.", "success");
      setFormOpen(false);
      setForm({
        generic_name: "",
        display_name: "",
        dosage_form: "Tablet",
        route: "Oral",
        release_mechanism: "Immediate Release",
        strength_summary: "500 mg",
        ingredient_name: "",
        strength_value: "500",
        strength_unit: "mg",
        initial_brand_name: "",
        manufacturer_name: "",
        mrp_reference_price: "120",
      });
      await load();
    } catch (err) {
      showToast("Duplicate or invalid", err instanceof ApiError ? err.message : "Could not add medicine.", "error");
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMed) return;
    try {
      await apiFetch(`/admin/medicines/${editingMed.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          generic_name: editingMed.generic_name,
          display_name: editingMed.display_name,
          dosage_form: editingMed.dosage_form,
          route: editingMed.route,
          release_mechanism: editingMed.release_mechanism,
          strength_summary: editingMed.strength_summary,
          verification_status: editingMed.verification_status,
        }),
      });
      showToast("Catalogue updated", `${editingMed.display_name} saved cleanly.`, "success");
      setEditingMed(null);
      await load();
    } catch (err) {
      showToast("Update failed", err instanceof ApiError ? err.message : "Could not update formulation.", "error");
    }
  };

  const handleDeactivate = async () => {
    if (!deactivateTarget) return;
    try {
      await apiFetch(`/admin/medicines/${deactivateTarget.id}`, { method: "DELETE" });
      showToast("Medicine deactivated", `${deactivateTarget.display_name} removed from active catalogue.`, "success");
      setDeactivateTarget(null);
      await load();
    } catch (err) {
      showToast("Deactivation failed", err instanceof ApiError ? err.message : "Could not deactivate medicine.", "error");
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46] flex items-center gap-2">
            <Pill className="w-6 h-6 text-[#159B75]" /> Medicine Formulation Catalogue
          </h1>
          <p className="text-sm text-[#70817E]">
            Enforces canonical formulation signatures to prevent unsafe duplicates ({total} formulations).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFormOpen(!formOpen)}
          className="pharmiq-gradient-primary rounded-xl px-4 py-2.5 text-xs font-bold text-white inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> Add Verified Formulation
        </button>
      </div>

      {formOpen && (
        <form onSubmit={handleAdd} className="pharmiq-card p-6 grid gap-3 sm:grid-cols-3 text-xs">
          <input
            required
            placeholder="Generic Name (e.g. Azithromycin)"
            value={form.generic_name}
            onChange={(e) => setForm({ ...form, generic_name: e.target.value })}
            className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
          />
          <input
            required
            placeholder="Display Name (e.g. Azithromycin 500 mg Tablet)"
            value={form.display_name}
            onChange={(e) => setForm({ ...form, display_name: e.target.value })}
            className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
          />
          <input
            required
            placeholder="Dosage Form (Tablet / Capsule / Syrup)"
            value={form.dosage_form}
            onChange={(e) => setForm({ ...form, dosage_form: e.target.value })}
            className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
          />
          <input
            required
            placeholder="Release Mechanism"
            value={form.release_mechanism}
            onChange={(e) => setForm({ ...form, release_mechanism: e.target.value })}
            className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
          />
          <input
            required
            type="number"
            min="0.01"
            step="any"
            placeholder="Strength Value (e.g. 500)"
            value={form.strength_value}
            onChange={(e) => setForm({ ...form, strength_value: e.target.value, strength_summary: `${e.target.value} ${form.strength_unit}` })}
            className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
          />
          <input
            placeholder="Initial Brand (e.g. Azithral 500)"
            value={form.initial_brand_name}
            onChange={(e) => setForm({ ...form, initial_brand_name: e.target.value })}
            className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
          />
          <button type="submit" className="sm:col-span-3 pharmiq-gradient-primary rounded-xl py-2.5 font-bold text-white">
            Create Catalogue Formulation
          </button>
        </form>
      )}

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
            placeholder="Search generic name, display name, strength, or brand..."
            className="w-full bg-transparent text-xs outline-none"
          />
        </div>
        <select
          aria-label="Filter by verification status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs font-semibold"
        >
          <option value="">All Statuses</option>
          <option value="VERIFIED">VERIFIED</option>
          <option value="PENDING_REVIEW">PENDING_REVIEW</option>
          <option value="REJECTED">REJECTED</option>
        </select>
      </div>

      {loading ? (
        <div className="pharmiq-card p-8 text-center text-sm text-[#70817E]">Loading catalogue medicines...</div>
      ) : meds.length === 0 ? (
        <div className="pharmiq-card p-8 text-center text-sm text-[#70817E]">No matching catalogue medicines found.</div>
      ) : (
        <div className="space-y-3">
          {meds.map((m) => (
            <div key={m.id} className="pharmiq-card p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-heading font-bold text-[#123D46]">{m.display_name}</h3>
                  <StatusBadge label={m.verification_status} />
                </div>
                <p className="text-xs text-[#70817E]">
                  {m.dosage_form} • {m.route} • {m.release_mechanism} • Schedule {m.schedule_category}
                </p>
                <p className="text-[11px] font-mono text-[#159B75]">Signature: {m.formulation_signature}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="text-right">
                  <p className="font-semibold text-[#172B2B]">{m.brands.length} verified brand(s)</p>
                  <p className="text-[#70817E]">{m.brands.map((b: any) => b.brand_name).join(", ") || "Generic only"}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingMed({ ...m })}
                  className="rounded-lg bg-[#EAF7F2] px-3 py-1.5 font-semibold text-[#159B75] inline-flex items-center gap-1"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeactivateTarget(m)}
                  className="rounded-lg border border-[#D9534F]/40 px-3 py-1.5 font-semibold text-[#D9534F] hover:bg-[#FCECEC] inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Deactivate
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-[#70817E]">
        <span>
          Page {page} of {totalPages} ({total} medicines)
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

      {editingMed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <form onSubmit={handleSaveEdit} className="pharmiq-card w-full max-w-lg bg-white p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
              <h2 className="font-heading text-base font-bold text-[#123D46]">Edit Catalogue Formulation</h2>
              <button type="button" onClick={() => setEditingMed(null)} aria-label="Close edit modal">
                <X className="w-4 h-4 text-[#70817E]" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-semibold mb-1">Display Name</label>
                <input
                  required
                  value={editingMed.display_name}
                  onChange={(e) => setEditingMed({ ...editingMed, display_name: e.target.value })}
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Generic Name</label>
                <input
                  required
                  value={editingMed.generic_name}
                  onChange={(e) => setEditingMed({ ...editingMed, generic_name: e.target.value })}
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Dosage Form</label>
                <input
                  required
                  value={editingMed.dosage_form}
                  onChange={(e) => setEditingMed({ ...editingMed, dosage_form: e.target.value })}
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Strength Summary</label>
                <input
                  required
                  value={editingMed.strength_summary}
                  onChange={(e) => setEditingMed({ ...editingMed, strength_summary: e.target.value })}
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Release Mechanism</label>
                <input
                  required
                  value={editingMed.release_mechanism}
                  onChange={(e) => setEditingMed({ ...editingMed, release_mechanism: e.target.value })}
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Status</label>
                <select
                  value={editingMed.verification_status}
                  onChange={(e) => setEditingMed({ ...editingMed, verification_status: e.target.value })}
                  className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2"
                >
                  <option value="VERIFIED">VERIFIED</option>
                  <option value="PENDING_REVIEW">PENDING_REVIEW</option>
                  <option value="REJECTED">REJECTED</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingMed(null)}
                className="rounded-xl border border-[#123D46]/15 px-4 py-2 font-semibold"
              >
                Cancel
              </button>
              <button type="submit" className="pharmiq-gradient-primary rounded-xl px-5 py-2 font-bold text-white">
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate Catalogue Medicine?"
        description={`Deactivating "${deactivateTarget?.display_name || ""}" removes it from future catalogue searches while preserving historical inventory and billing records.`}
        confirmLabel="Deactivate Medicine"
        danger
        onConfirm={handleDeactivate}
        onCancel={() => setDeactivateTarget(null)}
      />
    </div>
  );
}
