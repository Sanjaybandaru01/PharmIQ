import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PharmacyAnalyticsPage from "@/app/pharmacy/analytics/page";

const apiFetchMock = vi.fn();
vi.mock("@/lib/api", () => ({
  API_BASE: "http://127.0.0.1:8000/api/v1",
  apiFetch: (...args: any[]) => apiFetchMock(...args),
  getStoredTokens: () => ({ access: "tok", refresh: "ref" }),
}));

const DAILY_TODAY = {
  period_type: "daily",
  selected_date: "2026-12-16",
  prev_date: "2026-12-15",
  next_date: "2026-12-17",
  timezone: "Asia/Kolkata",
  hourly_breakdown: [
    { hour: "10:00", sales_amount: 150, bills_count: 1, units_sold: 3 },
  ],
  summary: {
    total_sales_amount: 150,
    total_bills_generated: 1,
    total_medicines_sold: 1,
    total_units_sold: 3,
    average_bill_value: 150,
  },
  top_selling_brands: [
    {
      brand_id: "b-1",
      brand_name: "Dolo 650",
      manufacturer: "Micro Labs",
      units_sold: 3,
      sales_value: 150,
      remaining_stock: 47,
      unit_share_pct: 100,
      last_sale_date: "2026-12-16",
      zero_sales_in_period: false,
    },
  ],
  least_selling_brands: [],
  medicine_sales: [
    {
      medicine_id: "m-1",
      medicine_name: "Paracetamol 650 mg Tablet",
      units_sold: 3,
      revenue: 150,
      remaining_stock: 47,
      last_sale_date: "2026-12-16",
    },
  ],
  transactions: [
    {
      id: "s-1",
      bill_number: "PIQ-20261216-AAA111",
      customer_name: "Today Customer",
      customer_contact: "9876543210",
      item_count: 1,
      total_quantity: 3,
      subtotal: 133.93,
      discount_amount: 0,
      tax_amount: 16.07,
      final_amount: 150,
      local_date: "2026-12-16",
      local_time: "10:15",
      created_at: "2026-12-16T04:45:00Z",
    },
  ],
  has_sales: true,
  empty_message: null,
};

const DAILY_EMPTY = {
  period_type: "daily",
  selected_date: "2026-11-10",
  prev_date: "2026-11-09",
  next_date: "2026-11-11",
  timezone: "Asia/Kolkata",
  hourly_breakdown: [],
  summary: {
    total_sales_amount: 0,
    total_bills_generated: 0,
    total_medicines_sold: 0,
    total_units_sold: 0,
    average_bill_value: 0,
  },
  top_selling_brands: [],
  least_selling_brands: [],
  medicine_sales: [],
  transactions: [],
  has_sales: false,
  empty_message: "No sales recorded for this period",
};

const WEEKLY_DATA = {
  period_type: "weekly",
  selected_date: "2026-11-11",
  week_start: "2026-11-09",
  week_end: "2026-11-15",
  week_label: "2026-11-09 to 2026-11-15",
  prev_week_date: "2026-11-04",
  next_week_date: "2026-11-18",
  timezone: "Asia/Kolkata",
  week_start_day: 0,
  daily_breakdown: [
    { date: "2026-11-09", day_label: "Mon", sales_amount: 200, bills_count: 1, units_sold: 4 },
    { date: "2026-11-10", day_label: "Tue", sales_amount: 0, bills_count: 0, units_sold: 0 },
    { date: "2026-11-11", day_label: "Wed", sales_amount: 120, bills_count: 1, units_sold: 2 },
    { date: "2026-11-12", day_label: "Thu", sales_amount: 0, bills_count: 0, units_sold: 0 },
    { date: "2026-11-13", day_label: "Fri", sales_amount: 0, bills_count: 0, units_sold: 0 },
    { date: "2026-11-14", day_label: "Sat", sales_amount: 0, bills_count: 0, units_sold: 0 },
    { date: "2026-11-15", day_label: "Sun", sales_amount: 0, bills_count: 0, units_sold: 0 },
  ],
  summary: {
    total_sales_amount: 320,
    total_bills_generated: 2,
    total_medicines_sold: 2,
    total_units_sold: 6,
    average_bill_value: 160,
  },
  top_selling_brands: [],
  least_selling_brands: [],
  medicine_sales: [],
  transactions: [],
  has_sales: true,
  empty_message: null,
};

const MONTHLY_OCT = {
  period_type: "monthly",
  year: 2026,
  month: 10,
  month_label: "October 2026",
  start_date: "2026-10-01",
  end_date: "2026-10-31",
  prev_year: 2026,
  prev_month: 9,
  next_year: 2026,
  next_month: 11,
  timezone: "Asia/Kolkata",
  weekly_breakdown: [
    { week_label: "Week 1 (1–7)", sales_amount: 540, bills_count: 3, units_sold: 9 },
  ],
  daily_breakdown: [
    { date: "2026-10-02", day: 2, sales_amount: 540, bills_count: 3, units_sold: 9 },
  ],
  summary: {
    total_sales_amount: 540,
    total_bills_generated: 3,
    total_medicines_sold: 2,
    total_units_sold: 9,
    average_bill_value: 180,
  },
  top_selling_brands: [],
  least_selling_brands: [],
  medicine_sales: [],
  transactions: [],
  has_sales: true,
  empty_message: null,
};

describe("PHARMIQ Pharmacy Analytics Tabs (Daily / Weekly / Monthly)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiFetchMock.mockImplementation(async (url: string) => {
      if (url === "/pharmacy/analytics/daily-report") return DAILY_TODAY;
      if (url.startsWith("/pharmacy/analytics/daily-report?date=2026-11-10")) return DAILY_EMPTY;
      if (url.startsWith("/pharmacy/analytics/weekly-report")) return WEEKLY_DATA;
      if (url.startsWith("/pharmacy/analytics/monthly-report")) return MONTHLY_OCT;
      throw new Error(`Unexpected URL: ${url}`);
    });
  });

  it("loads Daily Analytics by default and supports date selection with empty period zero state", async () => {
    render(<PharmacyAnalyticsPage />);

    await waitFor(() => {
      expect(screen.getByTestId("daily-analytics-panel")).toBeInTheDocument();
    });
    expect(screen.getByTestId("daily-selected-date")).toHaveTextContent("2026-12-16");
    expect(screen.getByTestId("summary-total-sales")).toHaveTextContent("₹150.00");
    expect(screen.getByTestId("summary-total-bills")).toHaveTextContent("1");
    expect(screen.getByTestId("summary-total-units")).toHaveTextContent("3");
    expect(screen.queryByTestId("weekly-analytics-panel")).not.toBeInTheDocument();
    expect(screen.queryByTestId("monthly-analytics-panel")).not.toBeInTheDocument();

    // Change to an empty date
    fireEvent.change(screen.getByLabelText("Select Daily Date"), {
      target: { value: "2026-11-10" },
    });

    await waitFor(() => {
      expect(screen.getByTestId("daily-selected-date")).toHaveTextContent("2026-11-10");
    });
    expect(screen.getByTestId("summary-total-sales")).toHaveTextContent("₹0.00");
    expect(screen.getByTestId("summary-total-bills")).toHaveTextContent("0");
    expect(screen.getByText("No sales recorded for this period")).toBeInTheDocument();
  });

  it("switches cleanly between Weekly and Monthly tabs without mixing period data", async () => {
    render(<PharmacyAnalyticsPage />);

    await waitFor(() => {
      expect(screen.getByTestId("daily-analytics-panel")).toBeInTheDocument();
    });

    // Switch to Weekly Analytics
    fireEvent.click(screen.getByRole("tab", { name: "Weekly Analytics" }));
    await waitFor(() => {
      expect(screen.getByTestId("weekly-analytics-panel")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("daily-analytics-panel")).not.toBeInTheDocument();
    expect(screen.getByTestId("weekly-range-label")).toHaveTextContent("2026-11-09 to 2026-11-15");
    expect(screen.getByTestId("summary-total-sales")).toHaveTextContent("₹320.00");

    // Pick a different date inside weekly view (mock currently shows selected_date 2026-11-11)
    fireEvent.change(screen.getByLabelText("Select Date in Week"), {
      target: { value: "2026-11-12" },
    });
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith("/pharmacy/analytics/weekly-report?date=2026-11-12");
    });

    // Switch to Monthly Analytics and select Month/Year
    fireEvent.click(screen.getByRole("tab", { name: "Monthly Analytics" }));
    await waitFor(() => {
      expect(screen.getByTestId("monthly-analytics-panel")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("weekly-analytics-panel")).not.toBeInTheDocument();
    expect(screen.getByTestId("monthly-selected-label")).toHaveTextContent("October 2026");
    expect(screen.getByTestId("summary-total-sales")).toHaveTextContent("₹540.00");

    fireEvent.change(screen.getByLabelText("Select Month"), { target: { value: "9" } });
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith("/pharmacy/analytics/monthly-report?year=2026&month=9");
    });
  });
});
