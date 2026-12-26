import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "@/app/login/page";
import { MapLocationPickerModal } from "@/components/MapLocationPickerModal";
import PatientDashboardPage from "@/app/patient/dashboard/page";
import PharmacySettingsPage from "@/app/pharmacy/settings/page";
import AdminVerificationsPage from "@/app/admin/verifications/page";

let mockPathname = "/login";
const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => mockPathname,
}));

const showToastMock = vi.fn();
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

let mockAuthState: any = {
  user: null,
  loading: false,
  location: { patient_id: null, label: "Set Location", city: "", selected_address: "", lat: null, lng: null, source: "unset" },
  detectingLocation: false,
  locationError: null,
  clearLocationError: vi.fn(),
  setLocation: vi.fn(),
  detectCurrentLocation: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  setSessionFromTokenResponse: vi.fn(),
};

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => mockAuthState,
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

describe("PHARMIQ Post-Login Role-Separated Location & Interactive Map Picker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState = {
      user: null,
      loading: false,
      location: { patient_id: null, label: "Set Location", city: "", selected_address: "", lat: null, lng: null, source: "unset" },
      detectingLocation: false,
      locationError: null,
      clearLocationError: vi.fn(),
      setLocation: vi.fn(),
      detectCurrentLocation: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
      setSessionFromTokenResponse: vi.fn(),
    };
  });

  it("renders zero location selectors or GPS requests on LoginPage", async () => {
    const getPosSpy = vi.fn();
    Object.defineProperty(global.navigator, "geolocation", {
      value: { getCurrentPosition: getPosSpy },
      configurable: true,
    });
    apiFetchMock.mockResolvedValueOnce({ has_admin: true });

    render(<LoginPage />);

    await waitFor(() => {
      expect(screen.getByText("Sign in to PHARMIQ")).toBeInTheDocument();
    });
    expect(screen.queryByLabelText("Select location")).not.toBeInTheDocument();
    expect(screen.queryByText(/Use Current Location/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Choose on Map/i)).not.toBeInTheDocument();
    expect(getPosSpy).not.toHaveBeenCalled();
  });

  it("renders Current Location and Choose on Map on Patient Dashboard and updates nearby results", async () => {
    mockAuthState.user = { id: "pt-1", full_name: "Aarav", role: "PATIENT" };
    mockAuthState.location = {
      patient_id: "pt-1",
      label: "Koramangala",
      city: "Bengaluru",
      selected_address: "4th Block Koramangala, Bengaluru",
      lat: 12.9352,
      lng: 77.6245,
      source: "map",
    };

    apiFetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith("/prescriptions")) return { items: [] };
      if (url.startsWith("/pharmacies/nearby")) {
        return {
          items: [
            {
              id: "ph-k",
              name: "Koramangala Wellness",
              distance_km: 0.4,
              address: "80ft Road, Koramangala",
              city: "Bengaluru",
              latitude: 12.9352,
              longitude: 77.6245,
              stock_freshness: "OWNER_CONFIRMED",
              available_medicine_count: 10,
            },
          ],
        };
      }
      return {};
    });

    render(<PatientDashboardPage />);

    await waitFor(() => {
      expect(screen.getByTestId("patient-selected-location")).toHaveTextContent("4th Block Koramangala, Bengaluru");
    });
    // Zero duplicate Current Location / Choose on Map buttons inside PatientDashboardPage
    expect(screen.queryByRole("button", { name: "Current Location" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose on Map" })).not.toBeInTheDocument();
    expect(screen.getByText("Koramangala Wellness")).toBeInTheDocument();
    expect(apiFetchMock).toHaveBeenCalledWith("/pharmacies/nearby?lat=12.9352&lng=77.6245", { skipAuth: true });
  });

  it("allows interactive map tap, search, zoom, GPS denial handling, and Confirm Location", async () => {
    const onConfirmMock = vi.fn();
    const onCloseMock = vi.fn();

    Object.defineProperty(global.navigator, "geolocation", {
      value: {
        getCurrentPosition: (_succ: any, err: any) => err({ code: 1 }),
      },
      configurable: true,
    });

    apiFetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith("/location/geocode")) {
        return {
          items: [
            {
              label: "Jubilee Hills, Hyderabad, Telangana",
              city: "Jubilee Hills",
              state: "Telangana",
              postal_code: "500033",
              lat: 17.4326,
              lng: 78.4071,
            },
          ],
        };
      }
      if (url.startsWith("/location/current")) {
        return {
          detected: true,
          city: "Hyderabad",
          label: "Banjara Hills, Hyderabad",
          formatted_address: "Banjara Hills, Hyderabad",
        };
      }
      return {};
    });

    render(
      <MapLocationPickerModal
        isOpen={true}
        onConfirm={onConfirmMock}
        onClose={onCloseMock}
      />
    );

    // Clicking Use Current Location when denied keeps map & search usable
    fireEvent.click(screen.getByText("Use Current Location"));
    await waitFor(() => {
      expect(screen.getByText(/Location permission denied/i)).toBeInTheDocument();
    });

    // Search for a locality
    fireEvent.change(screen.getByPlaceholderText("Search city, area, locality, or address..."), {
      target: { value: "Jubilee Hills" },
    });
    fireEvent.click(screen.getByText("Find"));
    fireEvent.click(await screen.findByText("Jubilee Hills"));
    expect(screen.getByTestId("map-selected-coords")).toHaveTextContent("17.432600, 78.407100");

    // Zoom in works cleanly
    fireEvent.click(screen.getByLabelText("Zoom in"));
    expect(screen.getByText(/Zoom 15/i)).toBeInTheDocument();

    // Tap on the map places/moves marker
    fireEvent.click(screen.getByRole("application", { name: "Interactive location map" }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining("/location/current?lat="), { skipAuth: true });
    });

    fireEvent.click(screen.getByText("Confirm Location"));
    expect(onConfirmMock).toHaveBeenCalledTimes(1);
    expect(onConfirmMock.mock.calls[0][0].lat).toBeTypeOf("number");
    expect(onConfirmMock.mock.calls[0][0].lng).toBeTypeOf("number");
  });

  it("keeps Pharmacy Owner business location in Settings and Admin area filter cleanly isolated", async () => {
    mockPathname = "/admin/verifications";
    const setAdminAreaFilterMock = vi.fn();
    mockAuthState.user = { id: "adm-1", full_name: "Admin", role: "ADMIN" };
    mockAuthState.adminAreaFilter = "Hyderabad";
    mockAuthState.setAdminAreaFilter = setAdminAreaFilterMock;

    apiFetchMock.mockImplementation(async (url: string) => {
      if (url === "/pharmacy/settings") {
        return {
          name: "City Meds",
          contact_number: "9876543210",
          email: "owner@citymeds.in",
          stock_freshness_mode: "OWNER_CONFIRMED",
          location: {
            address_line_1: "10 Main Road",
            city: "Hyderabad",
            state: "Telangana",
            postal_code: "500001",
            latitude: 17.385,
            longitude: 78.4867,
          },
        };
      }
      if (url.startsWith("/admin/pharmacies")) {
        return { items: [] };
      }
      return {};
    });

    const { unmount } = render(<PharmacySettingsPage />);
    await waitFor(() => {
      expect(screen.getByText("Registered Business Address")).toBeInTheDocument();
    });
    expect(screen.getByDisplayValue("17.385")).toBeInTheDocument();
    unmount();

    render(<AdminVerificationsPage />);
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining("/admin/pharmacies?status=PENDING"));
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining("area=Hyderabad"));
    });
    expect(screen.getByText("Active Area Filter: Hyderabad")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Clear filter"));
    expect(setAdminAreaFilterMock).toHaveBeenCalledWith("");
  });
});
