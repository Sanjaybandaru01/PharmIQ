import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PatientDashboardPage from "@/app/patient/dashboard/page";
import PrescriptionWorkflowPage from "@/app/patient/prescriptions/page";
import { Navbar } from "@/components/Navbar";
import { MapLocationPickerModal } from "@/components/MapLocationPickerModal";

let mockPathname = "/patient/prescriptions";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => mockPathname,
}));

const showToastMock = vi.fn();
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

let mockAuthState: any = {};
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

describe("PHARMIQ Camera Capture & Interactive Map Selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.URL.createObjectURL = vi.fn(() => "blob:camera-or-file");
    mockAuthState = {
      user: { id: "pt-1", full_name: "Ananya", role: "PATIENT" },
      location: {
        patient_id: "pt-1",
        label: "Set Location",
        city: "",
        selected_address: "",
        lat: null,
        lng: null,
        source: "unset",
      },
      detectingLocation: false,
      locationError: null,
      clearLocationError: vi.fn(),
      setLocation: vi.fn(),
      detectCurrentLocation: vi.fn(async () => ({
        label: "Hyderabad",
        city: "Hyderabad",
        selected_address: "KPHB, Hyderabad",
        lat: 17.4948,
        lng: 78.3996,
        source: "gps",
      })),
    };
  });

  it("shows Take Photo and Upload Existing File options when clicking Upload Prescription on Patient Dashboard", async () => {
    apiFetchMock.mockResolvedValue({ items: [] });
    render(<PatientDashboardPage />);

    fireEvent.click(await screen.findByRole("button", { name: /Upload Prescription/i }));
    expect(await screen.findByTestId("upload-choice-modal")).toBeInTheDocument();

    const takePhotoLink = screen.getByText("Take Photo").closest("a");
    const uploadFileLink = screen.getByText("Upload Existing File").closest("a");
    expect(takePhotoLink).toHaveAttribute("href", "/patient/prescriptions?mode=camera");
    expect(uploadFileLink).toHaveAttribute("href", "/patient/prescriptions?mode=file");
  });

  it("supports Take Photo camera capture, Retake Photo, Confirm Photo, and unified OCR verification workflow", async () => {
    const trackStopMock = vi.fn();
    Object.defineProperty(global.navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: trackStopMock }],
        })),
      },
      configurable: true,
    });
    HTMLMediaElement.prototype.play = vi.fn(async () => {});
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({ drawImage: vi.fn() }) as any);
    HTMLCanvasElement.prototype.toBlob = vi.fn((cb: any) => {
      cb(new Blob(["jpeg-bytes"], { type: "image/jpeg" }));
    });

    apiFetchMock.mockImplementation(async (url: string, opts?: RequestInit) => {
      if (url === "/prescriptions") return { items: [] };
      if (url === "/prescriptions/upload" && opts?.method === "POST") {
        return {
          id: "rx-cam-1",
          original_filename: "prescription_camera.jpg",
          content_type: "image/jpeg",
          signed_file_url: "/files/cam",
          status: "REVIEW_REQUIRED",
          created_at: "2026-12-23T09:00:00Z",
          ai_job: {
            provider_name: "local_document_ocr",
            model_version: "pypdf+winocr-1.0",
            status: "COMPLETED",
            requires_professional_review: false,
            processing_ms: 25,
            error_message: null,
            notice: null,
          },
          items: [
            {
              id: "item-1",
              line_number: 1,
              raw_text: "Crocin 650 Tablet",
              extracted_name: "Crocin",
              brand_name: null,
              active_ingredient: "Paracetamol",
              strength: "650 mg",
              dosage_form: "Tablet",
              release_mechanism: null,
              quantity: 10,
              ocr_confidence: 0.92,
              matching_confidence: 0.95,
              review_status: "NEEDS_REVIEW",
              safety_warning: null,
              matched_medicine_id: "med-1",
              patient_corrected: false,
            },
          ],
        };
      }
      return {};
    });

    render(<PrescriptionWorkflowPage />);

    // Open live camera
    fireEvent.click(await screen.findByTestId("option-take-photo"));
    expect(await screen.findByTestId("camera-capture-modal")).toBeInTheDocument();

    // Capture photo -> shows Retake Photo & Confirm Photo
    fireEvent.click(await screen.findByRole("button", { name: /Capture Photo/i }));
    expect(await screen.findByText("Retake Photo")).toBeInTheDocument();
    expect(trackStopMock).toHaveBeenCalled();

    // Retake -> returns to live viewfinder
    fireEvent.click(screen.getByText("Retake Photo"));
    expect(await screen.findByRole("button", { name: /Capture Photo/i })).toBeInTheDocument();

    // Re-capture and Confirm Photo -> shows unified Step 1 Preview + Extract Medicines
    fireEvent.click(screen.getByRole("button", { name: /Capture Photo/i }));
    fireEvent.click(await screen.findByText("Confirm Photo"));

    expect(await screen.findByTestId("selected-file-preview")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Extract Medicines"));

    // Proceeds to Verify Your Medicines (never bypassing verification!)
    await waitFor(() => {
      expect(screen.getByTestId("step-2-verify")).toBeInTheDocument();
    });
    expect(screen.getByDisplayValue("Crocin")).toBeInTheDocument();
  });

  it("centers MapLocationPickerModal around current GPS initially, allows searching another city, and confirms", async () => {
    const onConfirmMock = vi.fn();
    Object.defineProperty(global.navigator, "geolocation", {
      value: {
        getCurrentPosition: (succ: any) => succ({ coords: { latitude: 17.4483, longitude: 78.3915 } }),
      },
      configurable: true,
    });
    apiFetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith("/location/current")) {
        return {
          detected: true,
          city: "Hyderabad",
          state: "Telangana",
          postal_code: "500081",
          formatted_address: "Madhapur, Hyderabad, Telangana",
        };
      }
      if (url.startsWith("/location/geocode")) {
        return {
          items: [
            {
              label: "Dadar West, Mumbai, Maharashtra, 400028",
              city: "Mumbai",
              state: "Maharashtra",
              postal_code: "400028",
              lat: 19.0178,
              lng: 72.8478,
            },
          ],
        };
      }
      return {};
    });

    render(
      <MapLocationPickerModal
        isOpen={true}
        initialLat={null}
        initialLng={null}
        onConfirm={onConfirmMock}
        onClose={vi.fn()}
      />
    );

    // Centered at initial GPS location + current GPS blue marker displayed
    expect(await screen.findByTestId("map-current-gps-marker")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("map-selected-coords")).toHaveTextContent("17.448300, 78.391500");
    });

    // Search for a completely different city & PIN
    fireEvent.change(screen.getByPlaceholderText("Search city, area, locality, or address..."), {
      target: { value: "Mumbai 400028" },
    });
    fireEvent.click(screen.getByText("Find"));
    fireEvent.click(await screen.findByText("Mumbai"));

    expect(screen.getByTestId("map-selected-coords")).toHaveTextContent("19.017800, 72.847800");
    fireEvent.click(screen.getByText("Confirm Location"));
    expect(onConfirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ lat: 19.0178, lng: 72.8478, city: "Mumbai", postal_code: "400028" })
    );
  });

  it("saves Pharmacy Owner business location via global Navbar Business Location selector", async () => {
    mockPathname = "/pharmacy/dashboard";
    const updateOwnerLocMock = vi.fn(async () => {});
    mockAuthState.user = { id: "own-1", full_name: "Owner", role: "PHARMACY_OWNER" };
    mockAuthState.pharmacyLocation = {
      pharmacyId: "ph-1",
      pharmacyName: "Metro Care Pharmacy",
      address_line_1: "Old Road",
      city: "Hyderabad",
      state: "Telangana",
      postal_code: "500001",
      latitude: 17.385,
      longitude: 78.4867,
      label: "Hyderabad, Telangana",
    };
    mockAuthState.updatePharmacyBusinessLocation = updateOwnerLocMock;

    Object.defineProperty(global.navigator, "geolocation", {
      value: {
        getCurrentPosition: (succ: any) => succ({ coords: { latitude: 17.4483, longitude: 78.3915 } }),
      },
      configurable: true,
    });
    apiFetchMock.mockImplementation(async (url: string) => {
      if (url === "/notifications") return { unread_count: 0, items: [] };
      if (url.startsWith("/location/geocode")) {
        return {
          items: [
            {
              label: "Kothrud, Pune, Maharashtra, 411038",
              city: "Pune",
              state: "Maharashtra",
              postal_code: "411038",
              lat: 18.5074,
              lng: 73.8077,
            },
          ],
        };
      }
      return {};
    });

    render(<Navbar />);

    expect(screen.getByTestId("global-owner-location-selector")).toBeInTheDocument();
    expect(screen.getByText("Hyderabad, Telangana")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Business location"));
    fireEvent.click(await screen.findByText("Choose Business Location on Map"));
    fireEvent.change(screen.getByPlaceholderText("Search city, area, locality, or address..."), {
      target: { value: "Kothrud Pune" },
    });
    fireEvent.click(screen.getByText("Find"));
    fireEvent.click(await screen.findByText("Pune"));
    fireEvent.click(screen.getByText("Confirm Business Location"));

    await waitFor(() => {
      expect(updateOwnerLocMock).toHaveBeenCalledWith({
        address_line_1: "Kothrud, Pune, Maharashtra, 411038",
        city: "Pune",
        state: "Maharashtra",
        postal_code: "411038",
        latitude: 18.5074,
        longitude: 73.8077,
      });
    });
  });
});
