import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PharmacyInventoryPage from "@/app/pharmacy/inventory/page";

const showToastMock = vi.fn();
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

const apiFetchMock = vi.fn();
vi.mock("@/lib/api", () => ({
  apiFetch: (...args: any[]) => apiFetchMock(...args),
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    details?: any;
    constructor(s: number, c: string, m: string, d?: any) {
      super(m);
      this.status = s;
      this.code = c;
      this.details = d;
    }
  },
}));

describe("PHARMIQ Pharmacy Bulk CSV Inventory Import", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("refreshes inventory table after successful CSV import and renders all imported rows", async () => {
    let imported = false;
    apiFetchMock.mockImplementation(async (url: string, opts?: RequestInit) => {
      if (url.startsWith("/medicines/catalogue")) {
        return { items: [] };
      }
      if (url.startsWith("/pharmacy/inventory/import") && opts?.method === "POST") {
        imported = true;
        return {
          imported_or_updated: 2,
          parsed_rows: 2,
          valid_rows: 2,
          inserted_count: 2,
          updated_count: 0,
          rejected_count: 0,
          rejected_rows: [],
          errors: [],
          commit_status: "COMMITTED",
        };
      }
      if (url.startsWith("/pharmacy/inventory")) {
        return imported
          ? {
              total: 2,
              items: [
                {
                  id: "inv-1",
                  medicine_id: "med-1",
                  brand_name: "Dolo 650",
                  medicine_name: "Paracetamol 650 mg Tablet",
                  composition: "Paracetamol 650mg",
                  strength: "650 mg",
                  dosage_form: "Tablet",
                  available_quantity: 33,
                  selling_price: 2.5,
                  stock_status: "IN_STOCK",
                  last_confirmed_at: "2026-12-23T08:00:00Z",
                  is_marked_unavailable: false,
                },
                {
                  id: "inv-2",
                  medicine_id: "med-2",
                  brand_name: "Calpol 500",
                  medicine_name: "Paracetamol 500 mg Tablet",
                  composition: "Paracetamol 500mg",
                  strength: "500 mg",
                  dosage_form: "Tablet",
                  available_quantity: 46,
                  selling_price: 1.8,
                  stock_status: "IN_STOCK",
                  last_confirmed_at: "2026-12-23T08:00:00Z",
                  is_marked_unavailable: false,
                },
              ],
            }
          : { total: 0, items: [] };
      }
      return {};
    });

    const { container } = render(<PharmacyInventoryPage />);
    await waitFor(() => {
      expect(screen.getByText("Showing 0 of 0 item(s)")).toBeInTheDocument();
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const csvFile = new File(["medicine_name,brand\nParacetamol,Dolo 650"], "test.csv", {
      type: "text/csv",
    });
    fireEvent.change(fileInput, { target: { files: [csvFile] } });

    await waitFor(() => {
      expect(screen.getByText("Dolo 650")).toBeInTheDocument();
      expect(screen.getByText("Calpol 500")).toBeInTheDocument();
    });
    expect(screen.getByText("Showing 2 of 2 item(s)")).toBeInTheDocument();
    expect(screen.getByTestId("csv-import-report")).toHaveTextContent("Inserted: 2");
    expect(showToastMock).toHaveBeenCalledWith(
      "CSV Import Complete",
      expect.stringContaining("Inserted 2"),
      "success"
    );
  });

  it("never shows success toast when zero records are inserted", async () => {
    const { ApiError } = await import("@/lib/api");
    apiFetchMock.mockImplementation(async (url: string, opts?: RequestInit) => {
      if (url.startsWith("/medicines/catalogue")) return { items: [] };
      if (url.startsWith("/pharmacy/inventory/import") && opts?.method === "POST") {
        throw new ApiError(422, "CSV_IMPORT_NO_RECORDS", "CSV import failed: 0 of 2 row(s) were imported.", {
          parsed_rows: 2,
          valid_rows: 0,
          inserted_count: 0,
          updated_count: 0,
          rejected_count: 2,
          rejected_rows: [{ row: 2, brand: "", reason: "missing brand_name" }],
          commit_status: "ROLLED_BACK",
        });
      }
      return { total: 0, items: [] };
    });

    const { container } = render(<PharmacyInventoryPage />);
    await waitFor(() => {
      expect(screen.getByText("Showing 0 of 0 item(s)")).toBeInTheDocument();
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(["bad"], "bad.csv", { type: "text/csv" })] },
    });

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith(
        "Import failed",
        "CSV import failed: 0 of 2 row(s) were imported.",
        "error"
      );
    });
    expect(showToastMock).not.toHaveBeenCalledWith(
      "CSV Import Complete",
      expect.anything(),
      "success"
    );
    expect(screen.getByTestId("csv-import-report")).toHaveTextContent("Rejected: 2");
  });
});
