import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PrescriptionWorkflowPage from "@/app/patient/prescriptions/page";

const showToastMock = vi.fn();
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

const detectCurrentLocationMock = vi.fn(async () => ({
  label: "Indiranagar, Bengaluru",
  city: "Bengaluru",
  lat: 12.9784,
  lng: 77.6408,
  source: "gps",
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u-1", role: "PATIENT", full_name: "Test Patient" },
    location: {
      label: "Indiranagar, Bengaluru",
      city: "Bengaluru",
      lat: 12.9784,
      lng: 77.6408,
      source: "gps",
    },
    detectingLocation: false,
    detectCurrentLocation: detectCurrentLocationMock,
    setLocation: vi.fn(),
  }),
}));

const apiFetchMock = vi.fn();
vi.mock("@/lib/api", () => ({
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

const MOCK_UPLOADED_RX = {
  id: "rx-1",
  original_filename: "sample_rx.png",
  content_type: "image/png",
  signed_file_url: "/files/access",
  status: "REVIEW_REQUIRED",
  created_at: "2026-12-23T08:00:00Z",
  ai_job: {
    provider_name: "tesseract_ocr",
    model_version: "tesseract-ocr-5-eng",
    status: "REVIEW_REQUIRED",
    requires_professional_review: true,
    processing_ms: 42,
    error_message: null,
    notice: null,
  },
  items: [
    {
      id: "item-1",
      line_number: 1,
      raw_text: "Tab Paracetamol 650 mg - 10 tabs",
      extracted_name: "Paracetamol",
      brand_name: null,
      active_ingredient: "Paracetamol",
      strength: "650 mg",
      dosage_form: "Tablet",
      release_mechanism: null,
      quantity: 10,
      ocr_confidence: 0.88,
      matching_confidence: 0.96,
      review_status: "NEEDS_REVIEW",
      safety_warning: null,
      matched_medicine_id: "med-1",
      patient_corrected: false,
    },
    {
      id: "item-2",
      line_number: 2,
      raw_text: "Tab ???",
      extracted_name: "Needs verification",
      brand_name: null,
      active_ingredient: null,
      strength: null,
      dosage_form: "Tablet",
      release_mechanism: null,
      quantity: null,
      ocr_confidence: 0.42,
      matching_confidence: 0.0,
      review_status: "LOW_CONFIDENCE",
      safety_warning: "Medicine name could not be identified confidently.",
      matched_medicine_id: null,
      patient_corrected: false,
    },
  ],
};

describe("PHARMIQ 3-Step Prescription Upload, Verify, and Availability Workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.URL.createObjectURL = vi.fn(() => "blob:rx-preview");
  });

  it("enforces Verify Your Medicines before searching pharmacies and renders availability without reservation buttons", async () => {
    apiFetchMock.mockImplementation(async (url: string, opts?: RequestInit) => {
      if (url === "/prescriptions") return { items: [] };
      if (url === "/prescriptions/upload" && opts?.method === "POST") return MOCK_UPLOADED_RX;
      if (url === "/prescriptions/rx-1/items" && opts?.method === "PATCH") {
        return {
          ...MOCK_UPLOADED_RX,
          status: "CONFIRMED_BY_PATIENT",
          items: [
            MOCK_UPLOADED_RX.items[0],
            {
              ...MOCK_UPLOADED_RX.items[1],
              extracted_name: "Cetirizine",
              strength: "10 mg",
              dosage_form: "Tablet",
              quantity: 10,
              review_status: "PATIENT_VERIFIED",
            },
          ],
        };
      }
      if (url.startsWith("/prescriptions/rx-1/availability")) {
        return {
          prescription_id: "rx-1",
          radius_km: 25,
          filter: "nearest",
          total_pharmacies: 1,
          pharmacies: [
            {
              pharmacy_id: "ph-1",
              pharmacy_name: "Indiranagar Care Pharmacy",
              distance_km: 0.8,
              address: "42 100ft Road, Bengaluru",
              city: "Bengaluru",
              latitude: 12.9784,
              longitude: 77.6408,
              contact_number: "+919800000011",
              stock_freshness: "OWNER_CONFIRMED",
              available_count: 1,
              total_requested: 2,
              availability_tier: "PARTIAL",
              medicines: [
                {
                  prescription_item_id: "item-1",
                  medicine_name: "Paracetamol",
                  requested_brand: null,
                  strength: "650 mg",
                  dosage_form: "Tablet",
                  requested_quantity: 10,
                  status: "AVAILABLE",
                  stock_status: "IN_STOCK",
                  brand_name: "Dolo 650",
                  available_quantity: 33,
                  price: 2.5,
                  stock_freshness: "OWNER_CONFIRMED",
                  alternatives: [],
                },
                {
                  prescription_item_id: "item-2",
                  medicine_name: "Cetirizine",
                  requested_brand: null,
                  strength: "10 mg",
                  dosage_form: "Tablet",
                  requested_quantity: 10,
                  status: "OUT_OF_STOCK",
                  stock_status: "OUT_OF_STOCK",
                  brand_name: null,
                  available_quantity: 0,
                  price: null,
                  stock_freshness: null,
                  alternatives: [],
                },
              ],
            },
          ],
        };
      }
      return {};
    });

    const { container } = render(<PrescriptionWorkflowPage />);

    // Step 1: Upload
    await waitFor(() => {
      expect(screen.getByTestId("step-1-upload")).toBeInTheDocument();
    });
    const fileInput = container.querySelector('input[accept*="application/pdf"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(["rx"], "sample_rx.png", { type: "image/png" })] },
    });
    fireEvent.click(screen.getByText("Extract Medicines"));

    // Step 2: Verify Your Medicines screen appears with Tesseract OCR active
    await waitFor(() => {
      expect(screen.getByTestId("step-2-verify")).toBeInTheDocument();
    });
    expect(screen.getByTestId("active-ocr-provider")).toHaveTextContent(/Tesseract OCR/i);
    expect(screen.queryByText(/DOCUMENT_INTELLIGENCE|Azure/i)).not.toBeInTheDocument();
    expect(screen.getByText("Verify Your Medicines")).toBeInTheDocument();
    expect(screen.getByText("Needs verification")).toBeInTheDocument();
    expect(screen.getByText("Re-upload Prescription")).toBeInTheDocument();

    // CRITICAL: Availability API MUST NOT have been called before clicking Confirm Medicines
    expect(apiFetchMock).not.toHaveBeenCalledWith(expect.stringContaining("/availability"));

    // Edit low-confidence medicine name and click Confirm Medicines
    const med2Input = screen.getByDisplayValue("Needs verification");
    fireEvent.change(med2Input, { target: { value: "Cetirizine" } });
    fireEvent.click(screen.getByText("Confirm Medicines"));

    // Step 3: Availability results appear ONLY after Confirm Medicines
    await waitFor(() => {
      expect(screen.getByTestId("step-3-availability")).toBeInTheDocument();
    });
    expect(await screen.findByText("Indiranagar Care Pharmacy")).toBeInTheDocument();
    expect(screen.getByText("0.8 km away")).toBeInTheDocument();
    expect(screen.getByText("Available")).toBeInTheDocument();
    expect(screen.getByText("Out of stock")).toBeInTheDocument();
    expect(screen.getByText("All medicines available")).toBeInTheDocument();
    expect(screen.getByText("Partially available")).toBeInTheDocument();
    expect(screen.getByText("Nearest pharmacies")).toBeInTheDocument();

    // No reservation/booking buttons
    expect(screen.queryByText(/reserve/i)).not.toBeInTheDocument();
  });

  it("shows OCR failure error and manual medicine entry fallback without blocking the user", async () => {
    apiFetchMock.mockImplementation(async (url: string, opts?: RequestInit) => {
      if (url === "/prescriptions") return { items: [] };
      if (url === "/prescriptions/upload" && opts?.method === "POST") {
        return {
          ...MOCK_UPLOADED_RX,
          id: "rx-failed-1",
          status: "FAILED",
          ai_job: {
            provider_name: "tesseract_ocr",
            model_version: "tesseract-eng",
            status: "FAILED",
            requires_professional_review: true,
            processing_ms: 15,
            error_message: "Tesseract OCR service failed (HTTP 503). Please retry or enter medicines manually.",
            notice: null,
          },
          items: [],
        };
      }
      return {};
    });

    const { container } = render(<PrescriptionWorkflowPage />);
    await waitFor(() => expect(screen.getByTestId("step-1-upload")).toBeInTheDocument());

    const fileInput = container.querySelector('input[accept*="application/pdf"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(["bad-ocr"], "blurry.png", { type: "image/png" })] },
    });
    fireEvent.click(screen.getByText("Extract Medicines"));

    expect(await screen.findByText(/Tesseract OCR service failed/i)).toBeInTheDocument();
    const manualBtn = screen.getByRole("button", { name: /Enter Medicines Manually Instead/i });
    fireEvent.click(manualBtn);

    expect(await screen.findByTestId("step-2-verify")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Needs verification/i)).toBeInTheDocument();
  });
});
