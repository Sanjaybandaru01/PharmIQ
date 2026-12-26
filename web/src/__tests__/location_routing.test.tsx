import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Navbar } from "@/components/Navbar";
import { RouteModal } from "@/components/RouteModal";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/patient/pharmacies",
}));

const setLocationMock = vi.fn();
const detectCurrentLocationMock = vi.fn(async () => ({
  label: "Banjara Hills, Hyderabad",
  city: "Hyderabad",
  lat: 17.4156,
  lng: 78.4347,
  source: "gps",
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "pt-1", role: "PATIENT", full_name: "Patient" },
    location: {
      patient_id: "pt-1",
      label: "Banjara Hills, Hyderabad",
      city: "Hyderabad",
      selected_address: "Banjara Hills, Hyderabad",
      lat: 17.4156,
      lng: 78.4347,
      source: "gps",
    },
    detectingLocation: false,
    locationError: null,
    setLocation: setLocationMock,
    detectCurrentLocation: detectCurrentLocationMock,
    logout: vi.fn(),
  }),
}));

const apiFetchMock = vi.fn();
vi.mock("@/lib/api", () => ({
  apiFetch: (...args: any[]) => apiFetchMock(...args),
}));

describe("PHARMIQ Current Location Picker & Live Route Modal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows GPS detection and real place search in Navbar", async () => {
    apiFetchMock.mockImplementation(async (url: string) => {
      if (url === "/notifications") return { unread_count: 0, items: [] };
      if (url.startsWith("/location/geocode")) {
        return {
          total: 1,
          items: [
            {
              label: "Madhapur, Hyderabad, Telangana",
              city: "Madhapur",
              state: "Telangana",
              postal_code: "500081",
              lat: 17.4486,
              lng: 78.3908,
              source: "nominatim",
            },
          ],
        };
      }
      return {};
    });

    render(<Navbar />);

    fireEvent.click(screen.getByLabelText("Select location"));
    expect(screen.getByText("Use Current Location")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Use Current Location"));
    await waitFor(() => {
      expect(detectCurrentLocationMock).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("Use Current Location")).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText("Select location"));
    fireEvent.change(await screen.findByPlaceholderText("Search city, area, or address..."), {
      target: { value: "Madhapur" },
    });
    fireEvent.click(screen.getByLabelText("Search location"));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith("/location/geocode?q=Madhapur", { skipAuth: true });
    });

    fireEvent.click(await screen.findByText("Madhapur"));
    expect(setLocationMock).toHaveBeenCalledWith({
      label: "Madhapur",
      city: "Madhapur",
      selected_address: "Madhapur, Hyderabad, Telangana",
      lat: 17.4486,
      lng: 78.3908,
      source: "search",
    });
  });

  it("renders road route, distance, ETA, steps, and Google Maps link in RouteModal", async () => {
    apiFetchMock.mockResolvedValueOnce({
      source: "osrm_live",
      profile: "driving",
      distance_km: 2.75,
      duration_minutes: 7.5,
      geometry: [
        [78.4347, 17.4156],
        [78.442, 17.422],
      ],
      steps: [
        {
          instruction: "Turn right onto Road No 12",
          road_name: "Road No 12",
          distance_m: 850,
          duration_s: 120,
        },
      ],
      google_maps_url: "https://www.google.com/maps/dir/?api=1&origin=17.4156,78.4347&destination=17.422,78.442",
      openstreetmap_url: "https://www.openstreetmap.org/directions",
    });

    render(
      <RouteModal
        isOpen={true}
        onClose={vi.fn()}
        pharmacyName="Apollo Care Pharmacy"
        pharmacyAddress="Road No 12, Banjara Hills"
        destLat={17.422}
        destLng={78.442}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("route-distance")).toHaveTextContent("2.75 km");
    });
    expect(screen.getByTestId("route-duration")).toHaveTextContent("7.5 mins");
    expect(screen.getByText(/Turn right onto Road No 12/)).toBeInTheDocument();
    expect(screen.getByText("Open in Google Maps").closest("a")).toHaveAttribute(
      "href",
      expect.stringContaining("google.com/maps/dir")
    );
  });
});
