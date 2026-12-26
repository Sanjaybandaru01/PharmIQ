"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  IndianRupee,
  Package,
  Receipt,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { apiFetch } from "@/lib/api";

type AnalyticsTab = "daily" | "weekly" | "monthly";

interface SummaryMetrics {
  total_sales_amount: number;
  total_bills_generated: number;
  total_medicines_sold: number;
  total_units_sold: number;
  average_bill_value: number;
}

interface BrandMetric {
  brand_id: string;
  brand_name: string;
  manufacturer: string | null;
  units_sold: number;
  sales_value: number;
  remaining_stock: number;
  unit_share_pct: number;
  last_sale_date: string | null;
  zero_sales_in_period: boolean;
}

interface MedicineSaleMetric {
  medicine_id: string;
  medicine_name: string;
  units_sold: number;
  revenue: number;
  remaining_stock: number;
  last_sale_date: string | null;
}

interface SaleTransaction {
  id: string;
  bill_number: string;
  customer_name: string;
  customer_contact: string | null;
  item_count: number;
  total_quantity: number;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  final_amount: number;
  local_date: string;
  local_time: string;
  created_at: string;
}

interface DailyReportResponse {
  period_type: "daily";
  selected_date: string;
  prev_date: string;
  next_date: string;
  timezone: string;
  hourly_breakdown: {
    hour: string;
    sales_amount: number;
    bills_count: number;
    units_sold: number;
  }[];
  summary: SummaryMetrics;
  top_selling_brands: BrandMetric[];
  least_selling_brands: BrandMetric[];
  medicine_sales: MedicineSaleMetric[];
  transactions: SaleTransaction[];
  has_sales: boolean;
  empty_message: string | null;
}

interface WeeklyReportResponse {
  period_type: "weekly";
  selected_date: string;
  week_start: string;
  week_end: string;
  week_label: string;
  prev_week_date: string;
  next_week_date: string;
  timezone: string;
  week_start_day: number;
  daily_breakdown: {
    date: string;
    day_label: string;
    sales_amount: number;
    bills_count: number;
    units_sold: number;
  }[];
  summary: SummaryMetrics;
  top_selling_brands: BrandMetric[];
  least_selling_brands: BrandMetric[];
  medicine_sales: MedicineSaleMetric[];
  transactions: SaleTransaction[];
  has_sales: boolean;
  empty_message: string | null;
}

interface MonthlyReportResponse {
  period_type: "monthly";
  year: number;
  month: number;
  month_label: string;
  start_date: string;
  end_date: string;
  prev_year: number;
  prev_month: number;
  next_year: number;
  next_month: number;
  timezone: string;
  weekly_breakdown: {
    week_label: string;
    sales_amount: number;
    bills_count: number;
    units_sold: number;
  }[];
  daily_breakdown: {
    date: string;
    day: number;
    sales_amount: number;
    bills_count: number;
    units_sold: number;
  }[];
  summary: SummaryMetrics;
  top_selling_brands: BrandMetric[];
  least_selling_brands: BrandMetric[];
  medicine_sales: MedicineSaleMetric[];
  transactions: SaleTransaction[];
  has_sales: boolean;
  empty_message: string | null;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function formatCurrency(value: number): string {
  return `₹${Number(value || 0).toFixed(2)}`;
}

function SummaryCards({
  summary,
  periodLabel,
}: {
  summary: SummaryMetrics;
  periodLabel: string;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      <div className="pharmiq-card p-5">
        <div className="flex items-center justify-between text-xs font-medium text-[#70817E]">
          <span>Total Sales ({periodLabel})</span>
          <IndianRupee className="h-4 w-4 text-[#159B75]" />
        </div>
        <p className="mt-2 text-2xl font-bold text-[#172B2B]" data-testid="summary-total-sales">
          {formatCurrency(summary.total_sales_amount)}
        </p>
      </div>
      <div className="pharmiq-card p-5">
        <div className="flex items-center justify-between text-xs font-medium text-[#70817E]">
          <span>Total Bills Generated</span>
          <Receipt className="h-4 w-4 text-[#159B75]" />
        </div>
        <p className="mt-2 text-2xl font-bold text-[#172B2B]" data-testid="summary-total-bills">
          {summary.total_bills_generated}
        </p>
      </div>
      <div className="pharmiq-card p-5">
        <div className="flex items-center justify-between text-xs font-medium text-[#70817E]">
          <span>Distinct Medicines Sold</span>
          <Package className="h-4 w-4 text-[#27B6A0]" />
        </div>
        <p className="mt-2 text-2xl font-bold text-[#172B2B]" data-testid="summary-total-medicines">
          {summary.total_medicines_sold}
        </p>
      </div>
      <div className="pharmiq-card p-5">
        <div className="flex items-center justify-between text-xs font-medium text-[#70817E]">
          <span>Total Units Sold</span>
          <BarChart3 className="h-4 w-4 text-[#123D46]" />
        </div>
        <p className="mt-2 text-2xl font-bold text-[#172B2B]" data-testid="summary-total-units">
          {summary.total_units_sold}
        </p>
      </div>
      <div className="pharmiq-card p-5">
        <div className="flex items-center justify-between text-xs font-medium text-[#70817E]">
          <span>Average Bill Value</span>
          <IndianRupee className="h-4 w-4 text-[#123D46]" />
        </div>
        <p className="mt-2 text-2xl font-bold text-[#172B2B]">
          {formatCurrency(summary.average_bill_value)}
        </p>
      </div>
    </div>
  );
}

function BrandSection({
  title,
  items,
  isTop,
}: {
  title: string;
  items: BrandMetric[];
  isTop: boolean;
}) {
  return (
    <section className="pharmiq-card p-5">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-base font-bold text-[#172B2B]">
          {isTop ? (
            <TrendingUp className="h-4 w-4 text-[#159B75]" />
          ) : (
            <TrendingDown className="h-4 w-4 text-[#E6A23C]" />
          )}
          {title}
        </h3>
        <span className="text-xs text-[#70817E]">Ranked by units sold</span>
      </div>
      {items.length === 0 ? (
        <p className="mt-4 text-sm text-[#70817E]">No brand inventory tracked for this period.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E3ECE9] text-[#70817E]">
              <tr>
                <th className="py-2 pr-3">Brand</th>
                <th className="py-2 pr-3">Units</th>
                <th className="py-2 pr-3">Sales Value</th>
                <th className="py-2 pr-3">Share</th>
                <th className="py-2">Stock Left</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F5F3]">
              {items.map((brand) => (
                <tr key={brand.brand_id}>
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-[#172B2B]">{brand.brand_name}</p>
                    {brand.manufacturer && (
                      <p className="text-[11px] text-[#70817E]">{brand.manufacturer}</p>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-semibold text-[#172B2B]">
                    {brand.zero_sales_in_period ? (
                      <span className="text-[#70817E]">0 (No sales)</span>
                    ) : (
                      brand.units_sold
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-medium text-[#172B2B]">
                    {formatCurrency(brand.sales_value)}
                  </td>
                  <td className="py-2.5 pr-3 text-[#70817E]">{brand.unit_share_pct}%</td>
                  <td className="py-2.5 font-medium text-[#123D46]">{brand.remaining_stock}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function MedicineAndTransactionsSection({
  medicineSales,
  transactions,
  periodName,
}: {
  medicineSales: MedicineSaleMetric[];
  transactions: SaleTransaction[];
  periodName: string;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="pharmiq-card p-5">
        <h3 className="text-base font-bold text-[#172B2B]">
          Medicine-wise Sales & Remaining Stock
        </h3>
        <p className="text-xs text-[#70817E]">
          Actual quantities sold in {periodName} and live stock remaining.
        </p>
        {medicineSales.length === 0 ? (
          <p className="mt-4 text-sm text-[#70817E]">No medicine sales recorded for this period.</p>
        ) : (
          <div className="mt-4 max-h-80 overflow-y-auto overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E3ECE9] text-[#70817E]">
                <tr>
                  <th className="py-2 pr-3">Medicine</th>
                  <th className="py-2 pr-3">Units Sold</th>
                  <th className="py-2 pr-3">Revenue</th>
                  <th className="py-2">Remaining Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F5F3]">
                {medicineSales.map((m) => (
                  <tr key={m.medicine_id}>
                    <td className="py-2.5 pr-3 font-semibold text-[#172B2B]">{m.medicine_name}</td>
                    <td className="py-2.5 pr-3 font-medium text-[#159B75]">{m.units_sold}</td>
                    <td className="py-2.5 pr-3 font-medium text-[#172B2B]">
                      {formatCurrency(m.revenue)}
                    </td>
                    <td className="py-2.5 font-semibold text-[#123D46]">{m.remaining_stock}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="pharmiq-card p-5">
        <h3 className="text-base font-bold text-[#172B2B]">Completed Bills ({transactions.length})</h3>
        <p className="text-xs text-[#70817E]">
          Verified completed sales transactions inside {periodName}.
        </p>
        {transactions.length === 0 ? (
          <p className="mt-4 text-sm text-[#70817E]">No completed bills for this period.</p>
        ) : (
          <div className="mt-4 max-h-80 overflow-y-auto overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E3ECE9] text-[#70817E]">
                <tr>
                  <th className="py-2 pr-3">Bill No.</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Units</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2">Date & Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F5F3]">
                {transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 pr-3 font-semibold text-[#123D46]">{t.bill_number}</td>
                    <td className="py-2.5 pr-3 text-[#172B2B]">{t.customer_name}</td>
                    <td className="py-2.5 pr-3 text-[#70817E]">{t.total_quantity}</td>
                    <td className="py-2.5 pr-3 font-semibold text-[#159B75]">
                      {formatCurrency(t.final_amount)}
                    </td>
                    <td className="py-2.5 text-[#70817E]">
                      {t.local_date} {t.local_time}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function PharmacyAnalyticsPage() {
  const [activeTab, setActiveTab] = useState<AnalyticsTab>("daily");

  // Daily tab isolated state
  const [dailyDate, setDailyDate] = useState<string>("");
  const [dailyData, setDailyData] = useState<DailyReportResponse | null>(null);

  // Weekly tab isolated state
  const [weeklyDate, setWeeklyDate] = useState<string>("");
  const [weeklyData, setWeeklyData] = useState<WeeklyReportResponse | null>(null);

  // Monthly tab isolated state
  const [monthlySelection, setMonthlySelection] = useState<{ year: number; month: number } | null>(
    null
  );
  const [monthlyData, setMonthlyData] = useState<MonthlyReportResponse | null>(null);
  const [monthlyChartMode, setMonthlyChartMode] = useState<"weekly" | "daily">("weekly");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDaily = useCallback(async (targetDate: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = targetDate ? `?date=${encodeURIComponent(targetDate)}` : "";
      const res = await apiFetch<DailyReportResponse>(`/pharmacy/analytics/daily-report${qs}`);
      setDailyData(res);
    } catch (e: any) {
      setError(e?.message || "Failed to load daily analytics.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWeekly = useCallback(async (targetDate: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = targetDate ? `?date=${encodeURIComponent(targetDate)}` : "";
      const res = await apiFetch<WeeklyReportResponse>(`/pharmacy/analytics/weekly-report${qs}`);
      setWeeklyData(res);
    } catch (e: any) {
      setError(e?.message || "Failed to load weekly analytics.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMonthly = useCallback(async (selection: { year: number; month: number } | null) => {
    setLoading(true);
    setError(null);
    try {
      const qs = selection ? `?year=${selection.year}&month=${selection.month}` : "";
      const res = await apiFetch<MonthlyReportResponse>(`/pharmacy/analytics/monthly-report${qs}`);
      setMonthlyData(res);
    } catch (e: any) {
      setError(e?.message || "Failed to load monthly analytics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "daily") {
      loadDaily(dailyDate);
    } else if (activeTab === "weekly") {
      loadWeekly(weeklyDate);
    } else {
      loadMonthly(monthlySelection);
    }
  }, [activeTab, dailyDate, weeklyDate, monthlySelection, loadDaily, loadWeekly, loadMonthly]);

  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 7 }, (_, i) => currentYear - 4 + i);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#172B2B]">Sales & Stock Analytics</h1>
          <p className="text-sm text-[#70817E]">
            Isolated period reports calculated exclusively from completed sales bills.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Analytics Period Tabs"
          className="inline-flex rounded-xl border border-[#DCE8E4] bg-[#F6FAF9] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "daily"}
            onClick={() => setActiveTab("daily")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === "daily"
                ? "bg-[#159B75] text-white shadow-sm"
                : "text-[#172B2B] hover:bg-white"
            }`}
          >
            Daily Analytics
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "weekly"}
            onClick={() => setActiveTab("weekly")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === "weekly"
                ? "bg-[#159B75] text-white shadow-sm"
                : "text-[#172B2B] hover:bg-white"
            }`}
          >
            Weekly Analytics
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "monthly"}
            onClick={() => setActiveTab("monthly")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === "monthly"
                ? "bg-[#159B75] text-white shadow-sm"
                : "text-[#172B2B] hover:bg-white"
            }`}
          >
            Monthly Analytics
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#D9534F]/30 bg-[#FDF3F2] px-4 py-3 text-sm text-[#D9534F]">
          {error}
        </div>
      )}

      {loading && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="pharmiq-card h-24 animate-pulse bg-white/70 p-5" />
          ))}
        </div>
      )}

      {/* ==================== DAILY ANALYTICS TAB ==================== */}
      {activeTab === "daily" && dailyData && !loading && (
        <div className="space-y-6" data-testid="daily-analytics-panel">
          <div className="pharmiq-card flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <div className="flex items-center gap-2">
                <Calendar className="h-5 w-5 text-[#159B75]" />
                <h2 className="text-lg font-bold text-[#172B2B]">
                  Daily Sales — <span data-testid="daily-selected-date">{dailyData.selected_date}</span>
                </h2>
              </div>
              <p className="mt-1 flex items-center gap-1 text-xs text-[#70817E]">
                <Clock className="h-3.5 w-3.5" />
                Timezone: {dailyData.timezone} (exact local day 00:00 – 23:59)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Previous Day"
                onClick={() => setDailyDate(dailyData.prev_date)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#DCE8E4] bg-white px-3 py-2 text-xs font-semibold text-[#172B2B] hover:bg-[#EAF7F2]"
              >
                <ChevronLeft className="h-4 w-4" /> Prev Day
              </button>
              <input
                type="date"
                aria-label="Select Daily Date"
                value={dailyDate || dailyData.selected_date}
                onChange={(e) => setDailyDate(e.target.value)}
                className="rounded-xl border border-[#DCE8E4] bg-white px-3 py-2 text-sm text-[#172B2B]"
              />
              <button
                type="button"
                aria-label="Next Day"
                onClick={() => setDailyDate(dailyData.next_date)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#DCE8E4] bg-white px-3 py-2 text-xs font-semibold text-[#172B2B] hover:bg-[#EAF7F2]"
              >
                Next Day <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setDailyDate("")}
                className="rounded-xl bg-[#EAF7F2] px-3 py-2 text-xs font-semibold text-[#159B75] hover:bg-[#D7F0E6]"
              >
                Today
              </button>
            </div>
          </div>

          <SummaryCards summary={dailyData.summary} periodLabel={dailyData.selected_date} />

          {!dailyData.has_sales ? (
            <div className="pharmiq-card p-8 text-center">
              <p className="text-base font-semibold text-[#172B2B]">
                {dailyData.empty_message || "No sales recorded for this period"}
              </p>
              <p className="mt-1 text-xs text-[#70817E]">
                Select another date from the calendar above or generate a bill in Billing / New Sale.
              </p>
            </div>
          ) : (
            <section className="pharmiq-card p-5">
              <h3 className="text-base font-bold text-[#172B2B]">
                Hourly Sales Trend ({dailyData.selected_date})
              </h3>
              <div className="mt-4 flex h-44 items-end gap-2 overflow-x-auto pt-4">
                {(() => {
                  const activeHours = dailyData.hourly_breakdown.filter((h) => h.bills_count > 0 || h.sales_amount > 0);
                  const rows = activeHours.length > 0 ? activeHours : dailyData.hourly_breakdown;
                  const maxVal = Math.max(...rows.map((h) => h.sales_amount), 1);
                  return rows.map((h) => (
                    <div key={h.hour} className="flex min-w-[44px] flex-1 flex-col items-center gap-1">
                      <span className="text-[10px] font-semibold text-[#123D46]">
                        {formatCurrency(h.sales_amount)}
                      </span>
                      <div
                        className="w-full max-w-[36px] rounded-t-lg bg-[#159B75]"
                        style={{ height: `${Math.max((h.sales_amount / maxVal) * 110, 6)}px` }}
                        title={`${h.hour}: ${formatCurrency(h.sales_amount)} (${h.bills_count} bills, ${h.units_sold} units)`}
                      />
                      <span className="text-[10px] text-[#70817E]">{h.hour}</span>
                    </div>
                  ));
                })()}
              </div>
            </section>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <BrandSection
              title={`Best-Selling Brands (${dailyData.selected_date})`}
              items={dailyData.top_selling_brands}
              isTop={true}
            />
            <BrandSection
              title={`Least-Selling Brands (${dailyData.selected_date})`}
              items={dailyData.least_selling_brands}
              isTop={false}
            />
          </div>

          <MedicineAndTransactionsSection
            medicineSales={dailyData.medicine_sales}
            transactions={dailyData.transactions}
            periodName={dailyData.selected_date}
          />
        </div>
      )}

      {/* ==================== WEEKLY ANALYTICS TAB ==================== */}
      {activeTab === "weekly" && weeklyData && !loading && (
        <div className="space-y-6" data-testid="weekly-analytics-panel">
          <div className="pharmiq-card flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <div className="flex items-center gap-2">
                <Calendar className="h-5 w-5 text-[#159B75]" />
                <h2 className="text-lg font-bold text-[#172B2B]">
                  Weekly Sales — <span data-testid="weekly-range-label">{weeklyData.week_label}</span>
                </h2>
              </div>
              <p className="mt-1 flex items-center gap-1 text-xs text-[#70817E]">
                <Clock className="h-3.5 w-3.5" />
                Selected date {weeklyData.selected_date} • Week starts {WEEKDAY_NAMES[weeklyData.week_start_day] || "Monday"} • Timezone: {weeklyData.timezone}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Previous Week"
                onClick={() => setWeeklyDate(weeklyData.prev_week_date)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#DCE8E4] bg-white px-3 py-2 text-xs font-semibold text-[#172B2B] hover:bg-[#EAF7F2]"
              >
                <ChevronLeft className="h-4 w-4" /> Prev Week
              </button>
              <input
                type="date"
                aria-label="Select Date in Week"
                value={weeklyDate || weeklyData.selected_date}
                onChange={(e) => setWeeklyDate(e.target.value)}
                className="rounded-xl border border-[#DCE8E4] bg-white px-3 py-2 text-sm text-[#172B2B]"
              />
              <button
                type="button"
                aria-label="Next Week"
                onClick={() => setWeeklyDate(weeklyData.next_week_date)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#DCE8E4] bg-white px-3 py-2 text-xs font-semibold text-[#172B2B] hover:bg-[#EAF7F2]"
              >
                Next Week <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setWeeklyDate("")}
                className="rounded-xl bg-[#EAF7F2] px-3 py-2 text-xs font-semibold text-[#159B75] hover:bg-[#D7F0E6]"
              >
                Current Week
              </button>
            </div>
          </div>

          <SummaryCards summary={weeklyData.summary} periodLabel="Weekly" />

          {!weeklyData.has_sales ? (
            <div className="pharmiq-card p-8 text-center">
              <p className="text-base font-semibold text-[#172B2B]">
                {weeklyData.empty_message || "No sales recorded for this period"}
              </p>
              <p className="mt-1 text-xs text-[#70817E]">
                No completed bills found between {weeklyData.week_start} and {weeklyData.week_end}.
              </p>
            </div>
          ) : (
            <section className="pharmiq-card p-5">
              <h3 className="text-base font-bold text-[#172B2B]">
                Daily Breakdown Within Week ({weeklyData.week_label})
              </h3>
              <div className="mt-4 flex h-44 items-end gap-3 overflow-x-auto pt-4">
                {(() => {
                  const maxVal = Math.max(...weeklyData.daily_breakdown.map((d) => d.sales_amount), 1);
                  return weeklyData.daily_breakdown.map((d) => (
                    <div key={d.date} className="flex min-w-[68px] flex-1 flex-col items-center gap-1">
                      <span className="text-[10px] font-semibold text-[#123D46]">
                        {formatCurrency(d.sales_amount)}
                      </span>
                      <div
                        className="w-full max-w-[44px] rounded-t-lg bg-[#159B75]"
                        style={{
                          height: `${d.sales_amount > 0 ? Math.max((d.sales_amount / maxVal) * 110, 8) : 4}px`,
                          opacity: d.sales_amount > 0 ? 1 : 0.25,
                        }}
                        title={`${d.date}: ${formatCurrency(d.sales_amount)} (${d.bills_count} bills, ${d.units_sold} units)`}
                      />
                      <span className="text-[11px] font-semibold text-[#172B2B]">{d.day_label}</span>
                      <span className="text-[10px] text-[#70817E]">{d.date.slice(5)}</span>
                    </div>
                  ));
                })()}
              </div>
            </section>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <BrandSection
              title={`Top-Selling Brands (${weeklyData.week_label})`}
              items={weeklyData.top_selling_brands}
              isTop={true}
            />
            <BrandSection
              title={`Least-Selling Brands (${weeklyData.week_label})`}
              items={weeklyData.least_selling_brands}
              isTop={false}
            />
          </div>

          <MedicineAndTransactionsSection
            medicineSales={weeklyData.medicine_sales}
            transactions={weeklyData.transactions}
            periodName={weeklyData.week_label}
          />
        </div>
      )}

      {/* ==================== MONTHLY ANALYTICS TAB ==================== */}
      {activeTab === "monthly" && monthlyData && !loading && (
        <div className="space-y-6" data-testid="monthly-analytics-panel">
          <div className="pharmiq-card flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <div className="flex items-center gap-2">
                <Calendar className="h-5 w-5 text-[#159B75]" />
                <h2 className="text-lg font-bold text-[#172B2B]">
                  Monthly Sales — <span data-testid="monthly-selected-label">{monthlyData.month_label}</span>
                </h2>
              </div>
              <p className="mt-1 flex items-center gap-1 text-xs text-[#70817E]">
                <Clock className="h-3.5 w-3.5" />
                {monthlyData.start_date} to {monthlyData.end_date} • Timezone: {monthlyData.timezone}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Previous Month"
                onClick={() =>
                  setMonthlySelection({
                    year: monthlyData.prev_year,
                    month: monthlyData.prev_month,
                  })
                }
                className="inline-flex items-center gap-1 rounded-xl border border-[#DCE8E4] bg-white px-3 py-2 text-xs font-semibold text-[#172B2B] hover:bg-[#EAF7F2]"
              >
                <ChevronLeft className="h-4 w-4" /> Prev Month
              </button>
              <select
                aria-label="Select Month"
                value={monthlySelection?.month ?? monthlyData.month}
                onChange={(e) =>
                  setMonthlySelection({
                    year: monthlySelection?.year ?? monthlyData.year,
                    month: Number(e.target.value),
                  })
                }
                className="rounded-xl border border-[#DCE8E4] bg-white px-3 py-2 text-sm text-[#172B2B]"
              >
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={idx + 1}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select Year"
                value={monthlySelection?.year ?? monthlyData.year}
                onChange={(e) =>
                  setMonthlySelection({
                    year: Number(e.target.value),
                    month: monthlySelection?.month ?? monthlyData.month,
                  })
                }
                className="rounded-xl border border-[#DCE8E4] bg-white px-3 py-2 text-sm text-[#172B2B]"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="Next Month"
                onClick={() =>
                  setMonthlySelection({
                    year: monthlyData.next_year,
                    month: monthlyData.next_month,
                  })
                }
                className="inline-flex items-center gap-1 rounded-xl border border-[#DCE8E4] bg-white px-3 py-2 text-xs font-semibold text-[#172B2B] hover:bg-[#EAF7F2]"
              >
                Next Month <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setMonthlySelection(null)}
                className="rounded-xl bg-[#EAF7F2] px-3 py-2 text-xs font-semibold text-[#159B75] hover:bg-[#D7F0E6]"
              >
                Current Month
              </button>
            </div>
          </div>

          <SummaryCards summary={monthlyData.summary} periodLabel={monthlyData.month_label} />

          {!monthlyData.has_sales ? (
            <div className="pharmiq-card p-8 text-center">
              <p className="text-base font-semibold text-[#172B2B]">
                {monthlyData.empty_message || "No sales recorded for this period"}
              </p>
              <p className="mt-1 text-xs text-[#70817E]">
                No completed bills found for {monthlyData.month_label}.
              </p>
            </div>
          ) : (
            <section className="pharmiq-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-[#172B2B]">
                  {monthlyChartMode === "weekly" ? "Week-wise" : "Day-wise"} Sales Breakdown ({monthlyData.month_label})
                </h3>
                <div className="inline-flex rounded-lg border border-[#DCE8E4] bg-[#F6FAF9] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setMonthlyChartMode("weekly")}
                    className={`rounded-md px-3 py-1 font-semibold ${
                      monthlyChartMode === "weekly" ? "bg-[#159B75] text-white" : "text-[#70817E]"
                    }`}
                  >
                    Week-wise
                  </button>
                  <button
                    type="button"
                    onClick={() => setMonthlyChartMode("daily")}
                    className={`rounded-md px-3 py-1 font-semibold ${
                      monthlyChartMode === "daily" ? "bg-[#159B75] text-white" : "text-[#70817E]"
                    }`}
                  >
                    Day-wise
                  </button>
                </div>
              </div>

              {monthlyChartMode === "weekly" ? (
                <div className="mt-4 flex h-44 items-end gap-3 overflow-x-auto pt-4">
                  {(() => {
                    const maxVal = Math.max(
                      ...monthlyData.weekly_breakdown.map((w) => w.sales_amount),
                      1
                    );
                    return monthlyData.weekly_breakdown.map((w) => (
                      <div key={w.week_label} className="flex min-w-[90px] flex-1 flex-col items-center gap-1">
                        <span className="text-[10px] font-semibold text-[#123D46]">
                          {formatCurrency(w.sales_amount)}
                        </span>
                        <div
                          className="w-full max-w-[48px] rounded-t-lg bg-[#27B6A0]"
                          style={{
                            height: `${w.sales_amount > 0 ? Math.max((w.sales_amount / maxVal) * 110, 8) : 4}px`,
                            opacity: w.sales_amount > 0 ? 1 : 0.25,
                          }}
                          title={`${w.week_label}: ${formatCurrency(w.sales_amount)} (${w.bills_count} bills, ${w.units_sold} units)`}
                        />
                        <span className="text-[10px] text-[#70817E]">{w.week_label}</span>
                      </div>
                    ));
                  })()}
                </div>
              ) : (
                <div className="mt-4 flex h-44 items-end gap-1.5 overflow-x-auto pt-4">
                  {(() => {
                    const maxVal = Math.max(
                      ...monthlyData.daily_breakdown.map((d) => d.sales_amount),
                      1
                    );
                    return monthlyData.daily_breakdown.map((d) => (
                      <div key={d.date} className="flex min-w-[24px] flex-1 flex-col items-center gap-1">
                        <div
                          className="w-full max-w-[20px] rounded-t bg-[#159B75]"
                          style={{
                            height: `${d.sales_amount > 0 ? Math.max((d.sales_amount / maxVal) * 120, 6) : 3}px`,
                            opacity: d.sales_amount > 0 ? 1 : 0.2,
                          }}
                          title={`${d.date}: ${formatCurrency(d.sales_amount)} (${d.bills_count} bills, ${d.units_sold} units)`}
                        />
                        <span className="text-[10px] text-[#70817E]">{d.day}</span>
                      </div>
                    ));
                  })()}
                </div>
              )}
            </section>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <BrandSection
              title={`Top-Selling Brands (${monthlyData.month_label})`}
              items={monthlyData.top_selling_brands}
              isTop={true}
            />
            <BrandSection
              title={`Least-Selling Brands (${monthlyData.month_label})`}
              items={monthlyData.least_selling_brands}
              isTop={false}
            />
          </div>

          <MedicineAndTransactionsSection
            medicineSales={monthlyData.medicine_sales}
            transactions={monthlyData.transactions}
            periodName={monthlyData.month_label}
          />
        </div>
      )}
    </div>
  );
}
