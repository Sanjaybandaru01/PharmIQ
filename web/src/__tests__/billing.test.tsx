import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import PharmacyOwnerLayout from "@/app/pharmacy/layout";
import PharmacyDashboardPage from "@/app/pharmacy/dashboard/page";
import PharmacyBillingPage from "@/app/pharmacy/billing/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/pharmacy/billing",
}));

const showToastMock = vi.fn();
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

const apiFetchMock = vi.fn();
vi.mock("@/lib/api", () => ({
  API_BASE: "http://127.0.0.1:8000/api/v1",
  apiFetch: (...args: any[]) => apiFetchMock(...args),
  getStoredTokens: () => ({ access: "tok", refresh: "ref" }),
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(s: number, c: string, m: string) {
      super(m);
      this.status = s;
      this.code = c;
    }
  },
}));

const SAMPLE_INVENTORY = [
  {
    id: "inv-1",
    medicine_id: "med-1",
    medicine_name: "Paracetamol 650 mg Tablet",
    brand_name: "Dolo 650",
    composition: "Paracetamol 650mg",
    strength: "650 mg",
    dosage_form: "Tablet",
    gst_rate_pct: 12,
    available_quantity: 10,
    selling_price: 30,
    is_marked_unavailable: false,
  },
  {
    id: "inv-2",
    medicine_id: "med-2",
    medicine_name: "Pantoprazole 40 mg Enteric Coated Capsule",
    brand_name: "Pan 40 EC",
    composition: "Pantoprazole 40mg",
    strength: "40 mg",
    dosage_form: "Capsule",
    gst_rate_pct: 12,
    available_quantity: 5,
    selling_price: 100,
    is_marked_unavailable: false,
  },
];

describe("PHARMIQ Pharmacy Billing UI & Checkbox Workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders uniform sidebar items without special billing highlight", () => {
    render(
      <PharmacyOwnerLayout>
        <div>Content</div>
      </PharmacyOwnerLayout>
    );
    const billingLink = screen.getByText("Billing").closest("a");
    expect(billingLink).toBeInTheDocument();
    expect(billingLink?.className).not.toContain("pharmiq-gradient-primary");
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Inventory")).toBeInTheDocument();
    expect(screen.getByText("Sales History")).toBeInTheDocument();
    expect(screen.getByText("Analytics")).toBeInTheDocument();
    expect(screen.getByText("Pharmacy Profile")).toBeInTheDocument();
    expect(screen.getByText("Settings")).toBeInTheDocument();
  });

  it("renders New Bill card at top of Pharmacy Dashboard", async () => {
    apiFetchMock.mockResolvedValueOnce({
      pharmacy: {
        id: "ph-1",
        name: "Test Pharmacy",
        verification_status: "APPROVED",
        stock_freshness_mode: "OWNER_CONFIRMED",
      },
      metrics: {
        total_inventory_items: 2,
        in_stock_medicines: 2,
        low_stock_medicines: 0,
        out_of_stock_medicines: 0,
        fresh_inventory_items: 2,
        today_sales_amount: 0,
        today_bills_count: 0,
        today_units_sold: 0,
      },
      low_stock_alerts: [],
    });

    render(<PharmacyDashboardPage />);
    await waitFor(() => expect(screen.getByText("New Bill")).toBeInTheDocument());
    expect(screen.getByText("New Bill").closest("a")).toHaveAttribute("href", "/pharmacy/billing");
  });

  it("executes exact Add to Bill checkbox selection, combines duplicates, validates stock, and generates bill", async () => {
    apiFetchMock.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path.startsWith("/pharmacy/inventory")) {
        return { items: SAMPLE_INVENTORY };
      }
      if (path === "/pharmacy/sales" && opts?.method === "POST") {
        return {
          message: "Bill generated successfully.",
          sale: {
            id: "sale-1",
            bill_number: "PIQ-20261216-ABC123",
            pharmacy_name: "Test Pharmacy",
            customer_name: "Rahul",
            customer_contact: "9811122233",
            total_quantity: 3,
            subtotal: 90,
            discount_amount: 0,
            tax_amount: 10.8,
            final_amount: 100.8,
            created_at: new Date().toISOString(),
            items: [
              {
                id: "si-1",
                medicine_name: "Paracetamol 650 mg Tablet",
                brand_name: "Dolo 650",
                strength: "650 mg",
                quantity: 3,
                unit_price: 30,
                tax_rate_pct: 12,
                tax_amount: 10.8,
                line_total: 90,
              },
            ],
          },
        };
      }
      return {};
    });

    render(<PharmacyBillingPage />);
    await waitFor(() => expect(screen.getByText("Paracetamol 650 mg Tablet")).toBeInTheDocument());

    // Enter Customer Name & Contact
    fireEvent.change(screen.getByLabelText("Customer Name"), { target: { value: "Rahul" } });
    fireEvent.change(screen.getByLabelText("Contact Number"), { target: { value: "9811122233" } });

    // Search and select Dolo 650
    const searchInput = screen.getByLabelText("Search Medicine");
    fireEvent.change(searchInput, { target: { value: "Dolo" } });
    fireEvent.click(screen.getByText("Paracetamol 650 mg Tablet"));

    // Right side must still have 0 added medicines before ticking Add to Bill
    expect(screen.getByText("Medicines Added (0)")).toBeInTheDocument();

    // Insufficient stock check when quantity exceeds 10
    const qtyInput = screen.getByLabelText("Quantity:");
    fireEvent.change(qtyInput, { target: { value: "15" } });
    expect(screen.getByText("Insufficient stock. Only 10 units are available.")).toBeInTheDocument();

    // Enter valid qty 2 and tick Add to Bill checkbox
    fireEvent.change(qtyInput, { target: { value: "2" } });
    fireEvent.click(screen.getByLabelText("Add to Bill"));

    // Right side now shows Medicines Added (1) and search reset
    expect(screen.getByText("Medicines Added (1)")).toBeInTheDocument();
    expect((searchInput as HTMLInputElement).value).toBe("");

    // Select Dolo again and add 1 more -> must combine to 3, NOT duplicate row
    fireEvent.click(screen.getAllByText("Paracetamol 650 mg Tablet")[0]);
    fireEvent.change(screen.getByLabelText("Quantity:"), { target: { value: "1" } });
    fireEvent.click(screen.getByLabelText("Add to Bill"));
    expect(screen.getByText("Medicines Added (1)")).toBeInTheDocument();
    expect((screen.getByLabelText("Quantity for Dolo 650") as HTMLInputElement).value).toBe("3");

    // Add a second medicine (Pan 40 EC), verify count is 2, then remove it and verify recalculation
    fireEvent.click(screen.getAllByText("Pantoprazole 40 mg Enteric Coated Capsule")[0]);
    fireEvent.change(screen.getByLabelText("Quantity:"), { target: { value: "2" } });
    fireEvent.click(screen.getByLabelText("Add to Bill"));
    expect(screen.getByText("Medicines Added (2)")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Remove Pan 40 EC"));
    expect(screen.getByText("Medicines Added (1)")).toBeInTheDocument();

    // Generate Bill
    fireEvent.click(screen.getByRole("button", { name: "Generate Bill" }));
    await waitFor(() => expect(screen.getByText("Bill generated successfully.")).toBeInTheDocument());
    expect(screen.getByText("PIQ-20261216-ABC123")).toBeInTheDocument();
  });
});
