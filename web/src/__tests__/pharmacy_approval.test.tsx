import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PharmacyDashboardPage from "@/app/pharmacy/dashboard/page";

const apiFetchMock = vi.fn();

vi.mock("@/lib/api", () => ({
  API_BASE: "http://127.0.0.1:8000/api/v1",
  apiFetch: (...args: any[]) => apiFetchMock(...args),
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

const BASE_METRICS = {
  total_inventory_items: 4,
  in_stock_medicines: 4,
  low_stock_medicines: 0,
  out_of_stock_medicines: 0,
  fresh_inventory_items: 4,
  today_sales_amount: 0,
  today_bills_count: 0,
  today_units_sold: 0,
};

describe("PHARMIQ Pharmacy Owner Approval Lifecycle UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiFetchMock.mockReset();
  });

  it("shows Waiting for Admin Approval when PENDING and switches immediately to APPROVED on refresh", async () => {
    apiFetchMock
      .mockResolvedValueOnce({
        pharmacy: {
          id: "ph-99",
          name: "OUR PHARMACY",
          verification_status: "PENDING",
          stock_freshness_mode: "OWNER_CONFIRMED",
          location: {
            address_line_1: "12 MG Road",
            city: "Hyderabad",
            state: "Telangana",
            postal_code: "500072",
            latitude: 17.49,
            longitude: 78.39,
          },
        },
        metrics: BASE_METRICS,
        low_stock_alerts: [],
      })
      .mockResolvedValueOnce({
        pharmacy: {
          id: "ph-99",
          name: "OUR PHARMACY",
          verification_status: "APPROVED",
          verified_at: "2026-12-23T09:00:00Z",
          stock_freshness_mode: "OWNER_CONFIRMED",
          location: {
            address_line_1: "12 MG Road",
            city: "Hyderabad",
            state: "Telangana",
            postal_code: "500072",
            latitude: 17.49,
            longitude: 78.39,
          },
        },
        metrics: BASE_METRICS,
        low_stock_alerts: [],
      });

    render(<PharmacyDashboardPage />);

    expect(await screen.findByText("Waiting for Admin Approval")).toBeInTheDocument();
    expect(screen.getByText("PENDING")).toBeInTheDocument();
    expect(screen.getByText("Expired & Expiring-Soon Medicine Alerts")).toBeInTheDocument();
    expect(screen.queryByText("Open New Bill")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Refresh Status/i }));

    await waitFor(() => {
      expect(screen.getByText("APPROVED")).toBeInTheDocument();
      expect(screen.queryByText("Waiting for Admin Approval")).not.toBeInTheDocument();
      expect(screen.getByText(/Open New Bill/i)).toBeInTheDocument();
    });
  });

  it("displays REJECTED reason and calls PUT /pharmacy/resubmit", async () => {
    apiFetchMock
      .mockResolvedValueOnce({
        pharmacy: {
          id: "ph-100",
          name: "Rejected Pharmacy",
          verification_status: "REJECTED",
          rejection_reason: "Drug licence number mismatch",
          stock_freshness_mode: "OWNER_CONFIRMED",
        },
        metrics: BASE_METRICS,
        low_stock_alerts: [],
      })
      .mockResolvedValueOnce({
        id: "ph-100",
        verification_status: "PENDING",
      })
      .mockResolvedValueOnce({
        pharmacy: {
          id: "ph-100",
          name: "Rejected Pharmacy",
          verification_status: "PENDING",
          stock_freshness_mode: "OWNER_CONFIRMED",
        },
        metrics: BASE_METRICS,
        low_stock_alerts: [],
      });

    render(<PharmacyDashboardPage />);

    expect(await screen.findByText("Application Rejected")).toBeInTheDocument();
    expect(screen.getByText(/Drug licence number mismatch/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Resubmit Application/i }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        "/pharmacy/resubmit",
        expect.objectContaining({ method: "PUT" })
      );
      expect(screen.getByText("Waiting for Admin Approval")).toBeInTheDocument();
    });
  });
});
