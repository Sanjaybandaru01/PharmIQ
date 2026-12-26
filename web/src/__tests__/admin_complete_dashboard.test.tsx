import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminDashboardPage from "@/app/admin/dashboard/page";
import AdminLayout from "@/app/admin/layout";
import AdminVerificationsPage from "@/app/admin/verifications/page";
import AdminApprovedPharmaciesPage from "@/app/admin/approved/page";
import AdminRejectedPharmaciesPage from "@/app/admin/rejected/page";
import AdminUsersPage from "@/app/admin/users/page";
import AdminOwnersPage from "@/app/admin/owners/page";
import AdminCataloguePage from "@/app/admin/catalogue/page";
import AdminAuditLogsPage from "@/app/admin/audit-logs/page";
import { Navbar } from "@/components/Navbar";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/admin/dashboard",
}));

const showToastMock = vi.fn();
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "adm-1", full_name: "Platform Admin", role: "ADMIN" },
    location: { patient_id: null, label: "Set Location", city: "", selected_address: "", lat: null, lng: null, source: "unset" },
    adminAreaFilter: "",
    setAdminAreaFilter: vi.fn(),
    logout: vi.fn(),
  }),
}));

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

describe("PHARMIQ Complete Admin Dashboard & Pharmacy Verification Workflows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiFetchMock.mockReset();
  });

  it("renders clickable KPI cards on AdminDashboardPage linking to filtered routes", async () => {
    apiFetchMock.mockResolvedValueOnce({
      kpis: {
        total_patients: 14,
        total_pharmacy_owners: 6,
        registered_pharmacies: 5,
        pending_pharmacy_verifications: 2,
        approved_pharmacies: 2,
        rejected_pharmacies: 1,
        total_medicines_in_catalogue: 20,
        total_ai_jobs: 8,
        failed_ai_jobs: 1,
      },
      system_health: {
        api_status: "healthy",
        database_status: "connected",
        ai_ocr_service: "operational",
      },
    });

    render(<AdminDashboardPage />);

    expect(await screen.findByText("14")).toBeInTheDocument();
    expect(screen.getByText("Total Users").closest("a")).toHaveAttribute("href", "/admin/users");
    expect(screen.getByText("Total Pharmacy Owners").closest("a")).toHaveAttribute("href", "/admin/owners");
    expect(screen.getByText("Total Pharmacies").closest("a")).toHaveAttribute("href", "/admin/pharmacies");
    expect(screen.getByText("Pending Verifications").closest("a")).toHaveAttribute("href", "/admin/verifications");
    expect(screen.getByText("Approved Pharmacies").closest("a")).toHaveAttribute("href", "/admin/approved");
    expect(screen.getByText("Rejected Applications").closest("a")).toHaveAttribute("href", "/admin/rejected");
  });

  it("approves a PENDING pharmacy with confirmation and immediately removes it from Pending list", async () => {
    apiFetchMock
      .mockResolvedValueOnce({
        total: 2,
        items: [
          {
            id: "ph-a",
            name: "Pharmacy A",
            owner_name: "Owner A",
            email: "a@example.com",
            contact_number: "9000000001",
            verification_status: "PENDING",
            created_at: "2026-12-23T08:00:00Z",
            location: { address: "Road 1, Medchal, Telangana 501401" },
            licence: { licence_number: "LIC-A", issuing_authority: "DCA" },
          },
          {
            id: "ph-b",
            name: "Pharmacy B",
            owner_name: "Owner B",
            email: "b@example.com",
            contact_number: "9000000002",
            verification_status: "PENDING",
            created_at: "2026-12-23T08:05:00Z",
            location: { address: "Road 2, KPHB, Telangana 500072" },
            licence: { licence_number: "LIC-B", issuing_authority: "DCA" },
          },
        ],
      })
      .mockResolvedValueOnce({
        id: "ph-b",
        verification_status: "APPROVED",
      })
      .mockResolvedValueOnce({
        total: 1,
        items: [
          {
            id: "ph-a",
            name: "Pharmacy A",
            owner_name: "Owner A",
            email: "a@example.com",
            contact_number: "9000000001",
            verification_status: "PENDING",
            created_at: "2026-12-23T08:00:00Z",
            location: { address: "Road 1, Medchal, Telangana 501401" },
            licence: { licence_number: "LIC-A", issuing_authority: "DCA" },
          },
        ],
      });

    render(<AdminVerificationsPage />);

    expect(await screen.findByText("Pharmacy A")).toBeInTheDocument();
    expect(screen.getByText("Pharmacy B")).toBeInTheDocument();
    expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining("/admin/pharmacies?status=PENDING"));

    const approveBtns = screen.getAllByRole("button", { name: /^Approve$/i });
    fireEvent.click(approveBtns[1]); // Approve Pharmacy B

    // Confirmation dialog opens before backend mutation
    expect(await screen.findByText("Approve Pharmacy Application?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm Approval" }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        "/admin/pharmacies/ph-b/verification",
        expect.objectContaining({
          method: "PATCH",
          body: expect.stringContaining('"APPROVED"'),
        })
      );
      expect(screen.queryByText("Pharmacy B")).not.toBeInTheDocument();
      expect(screen.getByText("Pharmacy A")).toBeInTheDocument();
    });
  });

  it("renders Approved, Rejected, Users (PATIENT only), Owners, and Catalogue Edit/Deactivate flows", async () => {
    apiFetchMock.mockImplementation(async (url: string) => {
      if (url.includes("status=APPROVED")) {
        return {
          total: 1,
          items: [
            {
              id: "ph-b",
              name: "Approved MedPlus",
              owner_name: "Owner B",
              email: "b@example.com",
              contact_number: "9000000002",
              verification_status: "APPROVED",
              verified_at: "2026-12-23T09:00:00Z",
              created_at: "2026-12-23T08:00:00Z",
            },
          ],
        };
      }
      if (url.includes("status=REJECTED")) {
        return {
          total: 1,
          items: [
            {
              id: "ph-r",
              name: "Rejected Corner Chemists",
              owner_name: "Owner R",
              email: "r@example.com",
              contact_number: "9000000003",
              verification_status: "REJECTED",
              rejection_reason: "Expired drug licence",
              verified_at: "2026-12-23T09:10:00Z",
              created_at: "2026-12-23T08:00:00Z",
            },
          ],
        };
      }
      if (url.startsWith("/admin/users")) {
        return {
          total: 1,
          items: [
            {
              id: "pt-1",
              full_name: "Sita Devi",
              email: "sita@example.com",
              mobile_number: "+919000000010",
              role: "PATIENT",
              status: "ACTIVE",
              created_at: "2026-12-23T07:00:00Z",
            },
          ],
        };
      }
      if (url.startsWith("/admin/owners")) {
        return {
          total: 1,
          items: [
            {
              id: "own-1",
              full_name: "Ravi Kumar",
              email: "ravi@example.com",
              mobile_number: "+919000000020",
              status: "ACTIVE",
              created_at: "2026-12-23T07:00:00Z",
              pharmacy: {
                id: "ph-b",
                name: "Approved MedPlus",
                verification_status: "APPROVED",
                city: "Hyderabad",
              },
            },
          ],
        };
      }
      if (url.startsWith("/admin/medicines")) {
        return {
          total: 1,
          items: [
            {
              id: "med-1",
              display_name: "Paracetamol 650 mg Tablet",
              generic_name: "Paracetamol",
              dosage_form: "Tablet",
              route: "Oral",
              release_mechanism: "Immediate Release",
              strength_summary: "650 mg",
              schedule_category: "H",
              verification_status: "VERIFIED",
              formulation_signature: "paracetamol:650mg:tablet:oral:ir",
              brands: [{ id: "br-1", brand_name: "Crocin 650" }],
            },
          ],
        };
      }
      return {};
    });

    const a = render(<AdminApprovedPharmaciesPage />);
    expect(await screen.findByText("Approved MedPlus")).toBeInTheDocument();
    a.unmount();

    const r = render(<AdminRejectedPharmaciesPage />);
    expect(await screen.findByText(/Expired drug licence/i)).toBeInTheDocument();
    r.unmount();

    const u = render(<AdminUsersPage />);
    expect(await screen.findByText("Sita Devi")).toBeInTheDocument();
    expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining("/admin/users?role=PATIENT"));
    u.unmount();

    const o = render(<AdminOwnersPage />);
    expect(await screen.findByText("Ravi Kumar")).toBeInTheDocument();
    expect(screen.getByText("Approved MedPlus")).toBeInTheDocument();
    o.unmount();

    render(<AdminCataloguePage />);
    expect(await screen.findByText("Paracetamol 650 mg Tablet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Deactivate/i }));
    expect(await screen.findByText("Deactivate Catalogue Medicine?")).toBeInTheDocument();
  });

  it("removes Admin left sidebar completely and renders 10-option top navigation with active highlight", async () => {
    apiFetchMock.mockImplementation(async (url: string) => {
      if (url === "/notifications") return { unread_count: 0, items: [] };
      if (url.startsWith("/admin/audit-logs")) {
        return {
          items: [
            {
              id: "log-1",
              action: "PHARMACY_APPROVED",
              actor_user_id: "adm-1",
              actor_role: "ADMIN",
              resource_type: "PharmacyProfile",
              resource_id: "ph-b",
              details: { pharmacy_name: "Approved MedPlus" },
              created_at: "2026-12-23T09:00:00Z",
            },
          ],
        };
      }
      return {};
    });

    const { container } = render(
      <>
        <Navbar />
        <AdminLayout>
          <AdminAuditLogsPage />
        </AdminLayout>
      </>
    );

    // Zero left-side <aside> sidebar
    expect(container.querySelector("aside")).toBeNull();
    expect(screen.getByTestId("admin-fullwidth-layout")).toBeInTheDocument();
    expect(screen.getByTestId("admin-header-title")).toHaveTextContent("Admin Dashboard");
    expect(screen.getByTestId("admin-profile-badge")).toHaveTextContent("Platform Admin");

    const topNav = screen.getByTestId("admin-top-nav");
    for (const label of [
      "Overview",
      "Users",
      "Pharmacy Owners",
      "Pharmacies",
      "Verifications",
      "Approved Pharmacies",
      "Rejected Applications",
      "Medicines",
      "Audit Logs",
      "Platform Monitoring",
    ]) {
      expect(topNav).toHaveTextContent(label);
    }
    // Active Overview option highlighted
    expect(screen.getByRole("link", { name: "Overview" }).className).toContain("bg-[#159B75]");

    // Dedicated Audit Logs content loads from GET /admin/audit-logs
    expect(await screen.findByText("PHARMACY_APPROVED")).toBeInTheDocument();
  });
});
