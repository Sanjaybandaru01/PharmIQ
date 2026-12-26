"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  FileText,
  FileUp,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch, ApiError } from "@/lib/api";
import { RouteModal } from "@/components/RouteModal";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface RxItem {
  id: string;
  line_number: number;
  raw_text: string;
  extracted_name: string;
  brand_name: string | null;
  active_ingredient: string | null;
  strength: string | null;
  dosage_form: string | null;
  release_mechanism: string | null;
  quantity: number | null;
  ocr_confidence: number;
  matching_confidence: number;
  review_status: string;
  safety_warning: string | null;
  matched_medicine_id: string | null;
  patient_corrected: boolean;
}

interface PrescriptionRecord {
  id: string;
  original_filename: string;
  content_type: string;
  signed_file_url: string;
  status: string;
  created_at: string;
  ai_job: {
    provider_name: string;
    model_version: string;
    status: string;
    requires_professional_review: boolean;
    processing_ms: number;
    error_message: string | null;
    notice: string | null;
  } | null;
  items: RxItem[];
}

interface AlternativeStock {
  brand_name: string;
  medicine_name: string;
  strength: string;
  dosage_form: string;
  available_quantity: number;
  price: number;
  note: string;
}

interface PharmacyMedicineStatus {
  prescription_item_id: string;
  medicine_name: string;
  requested_brand: string | null;
  strength: string | null;
  dosage_form: string | null;
  requested_quantity: number | null;
  status: "AVAILABLE" | "OUT_OF_STOCK";
  stock_status: string;
  brand_name: string | null;
  available_quantity: number;
  price: number | null;
  stock_freshness: string | null;
  alternatives: AlternativeStock[];
}

interface PharmacyAvailabilityCard {
  pharmacy_id: string;
  pharmacy_name: string;
  distance_km: number | null;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  contact_number: string;
  stock_freshness: string;
  available_count: number;
  total_requested: number;
  availability_tier: "ALL_AVAILABLE" | "PARTIAL" | "NONE_AVAILABLE";
  medicines: PharmacyMedicineStatus[];
}

type WorkflowStep = 1 | 2 | 3;
type AvailabilityFilter = "nearest" | "all_available" | "partial";

export default function PrescriptionWorkflowPage() {
  const { location, locationError, detectCurrentLocation, openLocationSelector } = useAuth();
  const { showToast } = useToast();

  const [step, setStep] = useState<WorkflowStep>(1);

  // Step 1: Upload & Camera capture state
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedRx, setFailedRx] = useState<PrescriptionRecord | null>(null);
  const [history, setHistory] = useState<PrescriptionRecord[]>([]);

  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedCameraFile, setCapturedCameraFile] = useState<File | null>(null);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const modeHandledRef = useRef(false);

  const stopCameraStream = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const openDeviceCamera = useCallback(async () => {
    stopCameraStream();
    setCameraError(null);
    setCapturedCameraFile(null);
    setCapturedPreviewUrl(null);
    setCameraModalOpen(true);
    setCameraLoading(true);
    try {
      if (typeof navigator === "undefined" || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError("Live browser camera is unavailable on this device. Use the camera capture input or upload an existing file instead.");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraError("Camera access was denied or no camera device was found. You can use the mobile camera input or Upload Existing File instead.");
    } finally {
      setCameraLoading(false);
    }
  }, [stopCameraStream]);

  const captureCameraSnapshot = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const handleBlob = (blob: Blob | null) => {
      if (!blob) return;
      const file = new File([blob], `prescription_camera_${Date.now()}.jpg`, { type: "image/jpeg" });
      stopCameraStream();
      setCapturedCameraFile(file);
      setCapturedPreviewUrl(URL.createObjectURL(file));
    };
    if (typeof canvas.toBlob === "function") {
      canvas.toBlob(handleBlob, "image/jpeg", 0.92);
    }
  };

  const closeCameraModal = () => {
    stopCameraStream();
    setCameraModalOpen(false);
    setCapturedCameraFile(null);
    setCapturedPreviewUrl(null);
    setCameraError(null);
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  useEffect(() => {
    if (modeHandledRef.current || typeof window === "undefined") return;
    modeHandledRef.current = true;
    const mode = new URLSearchParams(window.location.search).get("mode");
    if (mode === "camera") {
      openDeviceCamera();
    } else if (mode === "file") {
      filePickerRef.current?.click();
    }
  }, [openDeviceCamera]);

  // Step 2: Verify Your Medicines state
  const [activeRx, setActiveRx] = useState<PrescriptionRecord | null>(null);
  const [editableItems, setEditableItems] = useState<RxItem[]>([]);
  const [deletedItemIds, setDeletedItemIds] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);

  // Step 3: Nearby Pharmacy Availability state (ONLY populated after Confirm Medicines)
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>("nearest");
  const [radiusKm, setRadiusKm] = useState<number>(25);
  const [searchingPharmacies, setSearchingPharmacies] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [locationDeniedNotice, setLocationDeniedNotice] = useState(false);
  const [pharmacies, setPharmacies] = useState<PharmacyAvailabilityCard[]>([]);
  const [routeTarget, setRouteTarget] = useState<PharmacyAvailabilityCard | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiFetch<{ items: PrescriptionRecord[] }>("/prescriptions");
      setHistory(res.items || []);
    } catch {
      // unauthenticated handled gracefully
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleFileSelect = (file: File) => {
    setUploadError(null);
    setFailedRx(null);
    const allowed = [".jpg", ".jpeg", ".png", ".webp", ".pdf"];
    const lower = file.name.toLowerCase();
    if (!allowed.some((ext) => lower.endsWith(ext))) {
      setUploadError("Unsupported file type. Please upload JPG, JPEG, PNG, WEBP, or PDF.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError("File exceeds maximum allowed size of 10 MB.");
      return;
    }
    setSelectedFile(file);
    if (file.type.startsWith("image/") || lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPreviewUrl(null);
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setUploading(true);
    setUploadError(null);
    setFailedRx(null);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      const created = await apiFetch<PrescriptionRecord>("/prescriptions/upload", {
        method: "POST",
        body: formData,
      });

      if (created.ai_job?.status === "FAILED") {
        const errMsg = created.ai_job.error_message || "Tesseract OCR could not process the uploaded file.";
        setUploadError(errMsg);
        setFailedRx(created);
        showToast("OCR failed", errMsg, "error");
        return;
      }

      setActiveRx(created);
      setEditableItems(created.items || []);
      setDeletedItemIds([]);
      setPharmacies([]);
      setHistory((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
      setStep(2);

      const noDetected =
        !created.items ||
        created.items.length === 0 ||
        created.items.every((it) => !it.extracted_name.trim());
      if (noDetected) {
        showToast(
          "No medicines detected",
          "You can add or enter medicines manually on the verification screen.",
          "warning"
        );
      } else {
        showToast(
          "Medicines extracted",
          "Please verify your medicines before searching nearby pharmacies.",
          created.ai_job?.requires_professional_review ? "warning" : "success"
        );
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Failed to upload prescription. Please sign in as a Patient.";
      setUploadError(msg);
      showToast("Upload failed", msg, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleResetToUpload = () => {
    setStep(1);
    setSelectedFile(null);
    setPreviewUrl(null);
    setUploadError(null);
    setFailedRx(null);
    setActiveRx(null);
    setEditableItems([]);
    setDeletedItemIds([]);
    setPharmacies([]);
    setAvailabilityError(null);
  };

  const updateField = (idx: number, field: keyof RxItem, value: string | number | null) => {
    setEditableItems((prev) => prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it)));
  };

  const handleRemoveItem = (id: string) => {
    if (!id.startsWith("new-")) {
      setDeletedItemIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    }
    setEditableItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleAddMedicine = () => {
    setEditableItems((prev) => [
      ...prev,
      {
        id: `new-${Date.now()}-${prev.length}`,
        line_number: prev.length + 1,
        raw_text: "",
        extracted_name: "",
        brand_name: "",
        active_ingredient: "",
        strength: "",
        dosage_form: "Tablet",
        release_mechanism: null,
        quantity: null,
        ocr_confidence: 1.0,
        matching_confidence: 0.0,
        review_status: "NEEDS_REVIEW",
        safety_warning: null,
        matched_medicine_id: null,
        patient_corrected: true,
      },
    ]);
  };

  const fetchAvailabilityForPrescription = useCallback(
    async (
      prescriptionId: string,
      coords: { lat: number | null; lng: number | null },
      rad: number,
      flt: AvailabilityFilter
    ) => {
      setSearchingPharmacies(true);
      setAvailabilityError(null);
      try {
        const qs = new URLSearchParams({
          radius_km: String(rad),
          filter: flt,
        });
        if (coords.lat !== null && coords.lng !== null) {
          qs.set("lat", String(coords.lat));
          qs.set("lng", String(coords.lng));
        }
        const res = await apiFetch<{ pharmacies: PharmacyAvailabilityCard[] }>(
          `/prescriptions/${prescriptionId}/availability?${qs.toString()}`
        );
        setPharmacies(res.pharmacies || []);
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : "Inventory search failed.";
        setAvailabilityError(msg);
        showToast("Availability lookup failed", msg, "error");
      } finally {
        setSearchingPharmacies(false);
      }
    },
    [showToast]
  );

  // Triggered ONLY when patient clicks "Confirm Medicines" in Step 2
  const handleConfirmMedicines = async () => {
    if (!activeRx) return;
    const nonEmptyItems = editableItems.filter((it) => it.extracted_name.trim().length > 0);
    if (nonEmptyItems.length === 0) {
      showToast("Medicine required", "Please verify or add at least one medicine name before confirming.", "warning");
      return;
    }

    const existingToSave = nonEmptyItems.filter((it) => !it.id.startsWith("new-"));
    const newlyAdded = nonEmptyItems.filter((it) => it.id.startsWith("new-"));

    setConfirming(true);
    try {
      const updated = await apiFetch<PrescriptionRecord>(`/prescriptions/${activeRx.id}/items`, {
        method: "PATCH",
        body: JSON.stringify({
          confirm_prescription_review: true,
          deleted_item_ids: deletedItemIds,
          items: existingToSave.map((it) => ({
            id: it.id,
            extracted_name: it.extracted_name.trim(),
            brand_name: it.brand_name?.trim() || null,
            active_ingredient: it.active_ingredient?.trim() || it.extracted_name.trim(),
            strength: it.strength?.trim() || null,
            dosage_form: it.dosage_form?.trim() || null,
            release_mechanism: it.release_mechanism?.trim() || null,
            quantity: it.quantity ? Number(it.quantity) : null,
            confirm_verified: true,
          })),
          new_items: newlyAdded.map((it) => ({
            extracted_name: it.extracted_name.trim(),
            brand_name: it.brand_name?.trim() || null,
            active_ingredient: it.active_ingredient?.trim() || it.extracted_name.trim(),
            strength: it.strength?.trim() || null,
            dosage_form: it.dosage_form?.trim() || null,
            release_mechanism: it.release_mechanism?.trim() || null,
            quantity: it.quantity ? Number(it.quantity) : null,
          })),
        }),
      });

      setActiveRx(updated);
      setEditableItems(updated.items || []);
      setDeletedItemIds([]);
      setStep(3);

      // Step 3: Obtain patient's current location with permission if none selected yet in global header
      let coords = { lat: location.lat, lng: location.lng };
      if (coords.lat === null || coords.lng === null) {
        const detected = await detectCurrentLocation();
        if (detected.lat !== null && detected.lng !== null) {
          coords = { lat: detected.lat, lng: detected.lng };
          setLocationDeniedNotice(false);
        } else {
          setLocationDeniedNotice(true);
        }
      }

      await fetchAvailabilityForPrescription(updated.id, coords, radiusKm, availabilityFilter);
    } catch (err) {
      showToast(
        "Confirmation failed",
        err instanceof ApiError ? err.message : "Could not confirm medicines.",
        "error"
      );
    } finally {
      setConfirming(false);
    }
  };

  // Refresh availability when Step 3 filters, radius, or location change
  useEffect(() => {
    if (step === 3 && activeRx?.status === "CONFIRMED_BY_PATIENT") {
      fetchAvailabilityForPrescription(
        activeRx.id,
        { lat: location.lat, lng: location.lng },
        radiusKm,
        availabilityFilter
      );
    }
  }, [step, activeRx?.id, activeRx?.status, location.lat, location.lng, radiusKm, availabilityFilter, fetchAvailabilityForPrescription]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
      {/* Header + 3-Step Indicator */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46]">
            Prescription Medicine Finder
          </h1>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <p className="text-sm text-[#70817E]">
              Upload your prescription, verify extracted medicines, and check live nearby pharmacy availability.
            </p>
            <span
              data-testid="active-ocr-provider"
              className="inline-flex items-center rounded-full bg-[#EAF7F2] border border-[#159B75]/25 px-2.5 py-0.5 text-[11px] font-bold text-[#159B75]"
            >
              Active OCR: Tesseract OCR
            </span>
          </div>
        </div>

        <ol className="flex items-center gap-2 text-xs font-semibold" aria-label="Workflow steps">
          {[
            { num: 1 as WorkflowStep, title: "1. Upload" },
            { num: 2 as WorkflowStep, title: "2. Verify" },
            { num: 3 as WorkflowStep, title: "3. Availability" },
          ].map((s) => (
            <li
              key={s.num}
              className={`rounded-xl px-3 py-1.5 border ${
                step === s.num
                  ? "bg-[#159B75] text-white border-[#159B75]"
                  : step > s.num
                  ? "bg-[#EAF7F2] text-[#159B75] border-[#159B75]/30"
                  : "bg-[#F6FAF9] text-[#70817E] border-[#123D46]/10"
              }`}
            >
              {s.title}
            </li>
          ))}
        </ol>
      </div>

      {/* ======================== STEP 1: UPLOAD PRESCRIPTION ======================== */}
      {step === 1 && (
        <div className="grid gap-6 lg:grid-cols-12" data-testid="step-1-upload">
          <div className="lg:col-span-7 space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFileSelect(f);
              }}
              className={`pharmiq-card p-7 border-2 border-dashed text-center transition ${
                dragOver ? "border-[#159B75] bg-[#EAF7F2]/60" : "border-[#123D46]/15"
              }`}
            >
              <div className="mx-auto w-14 h-14 rounded-2xl bg-[#EAF7F2] text-[#159B75] flex items-center justify-center mb-4">
                <FileUp className="w-7 h-7" />
              </div>
              <h2 className="font-heading text-lg font-bold text-[#123D46]">
                Upload Prescription Image or PDF
              </h2>
              <p className="text-xs text-[#70817E] mt-1">
                Choose Take Photo to capture with your camera (with retake & preview) or Upload Existing File for JPG, JPEG, PNG, and PDF up to 10 MB.
              </p>

              <div className="mt-5 grid gap-3 sm:grid-cols-2 text-left">
                <button
                  type="button"
                  data-testid="option-take-photo"
                  onClick={openDeviceCamera}
                  className="rounded-2xl border border-[#159B75]/35 bg-[#EAF7F2]/60 p-4 flex items-center gap-3 hover:border-[#159B75] hover:bg-[#EAF7F2] transition"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#159B75] text-white flex items-center justify-center shrink-0">
                    <Camera className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="font-heading text-sm font-bold text-[#123D46]">Take Photo</p>
                    <p className="text-[11px] text-[#70817E]">Open camera, capture & preview</p>
                  </div>
                </button>

                <label
                  data-testid="option-upload-file"
                  className="cursor-pointer rounded-2xl border border-[#123D46]/15 bg-[#F6FAF9] p-4 flex items-center gap-3 hover:border-[#159B75] hover:bg-white transition"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#123D46] text-white flex items-center justify-center shrink-0">
                    <FileUp className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="font-heading text-sm font-bold text-[#123D46]">Upload Existing File</p>
                    <p className="text-[11px] text-[#70817E]">Select JPG, JPEG, PNG, or PDF</p>
                  </div>
                  <input
                    ref={filePickerRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.pdf,image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) handleFileSelect(f);
                    }}
                  />
                </label>
              </div>

              {uploadError && (
                <div className="mt-4 rounded-xl border border-[#D9534F]/40 bg-[#FDF3F2] px-4 py-3 text-xs font-medium text-[#D9534F] text-left space-y-2.5">
                  <p>{uploadError}</p>
                  {failedRx && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveRx(failedRx);
                        setEditableItems([]);
                        setDeletedItemIds([]);
                        setStep(2);
                        handleAddMedicine();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-[#123D46]/15 px-3 py-1.5 text-[11px] font-bold text-[#123D46] hover:border-[#159B75]"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#159B75]" /> Enter Medicines Manually Instead
                    </button>
                  )}
                </div>
              )}

              {selectedFile && (
                <div className="mt-5 rounded-xl bg-[#F6FAF9] p-4 text-left space-y-3 border border-[#123D46]/10" data-testid="selected-file-preview">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold text-[#172B2B] truncate">{selectedFile.name}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[#70817E]">{(selectedFile.size / 1024).toFixed(1)} KB</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFile(null);
                          setPreviewUrl(null);
                        }}
                        className="text-[11px] font-semibold text-[#D9534F] hover:underline"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt="Prescription preview"
                      className="max-h-56 w-full object-contain rounded-lg border border-[#123D46]/10 bg-white"
                    />
                  ) : (
                    <div
                      data-testid="pdf-file-preview"
                      className="rounded-lg border border-[#123D46]/10 bg-white p-4 flex items-center gap-3 text-xs"
                    >
                      <FileText className="w-6 h-6 text-[#159B75] shrink-0" />
                      <div>
                        <p className="font-bold text-[#123D46]">PDF Document Preview Ready</p>
                        <p className="text-[#70817E]">Click Extract Medicines to run OCR and inspect extracted medicines.</p>
                      </div>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={handleUpload}
                    className="w-full pharmiq-gradient-primary rounded-xl py-3 text-xs font-bold text-white inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {uploading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Processing OCR & Extracting Medicines...
                      </>
                    ) : (
                      "Extract Medicines"
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 pharmiq-card p-6 space-y-4">
            <h2 className="font-heading text-base font-bold text-[#123D46]">
              Recent Uploads
            </h2>
            {history.length === 0 ? (
              <p className="text-xs text-[#70817E]">
                No prescriptions uploaded yet. Upload an image or PDF on the left to begin.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {history.map((rx) => (
                  <div
                    key={rx.id}
                    className="rounded-xl border border-[#123D46]/10 bg-[#F6FAF9] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#172B2B] truncate">{rx.original_filename}</span>
                      <StatusBadge label={rx.status} />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#70817E]">
                      <span>{rx.items.length} medicine(s) extracted</span>
                      <span>{new Date(rx.created_at).toLocaleDateString()}</span>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveRx(rx);
                          setEditableItems(rx.items || []);
                          setDeletedItemIds([]);
                          setStep(2);
                        }}
                        className="rounded-lg bg-white border border-[#123D46]/15 px-3 py-1.5 text-[11px] font-semibold text-[#123D46] hover:border-[#159B75]"
                      >
                        Verify Medicines
                      </button>
                      {rx.status === "CONFIRMED_BY_PATIENT" && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveRx(rx);
                            setEditableItems(rx.items || []);
                            setStep(3);
                          }}
                          className="rounded-lg bg-[#EAF7F2] px-3 py-1.5 text-[11px] font-bold text-[#159B75]"
                        >
                          View Availability
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================== STEP 2: VERIFY YOUR MEDICINES ======================== */}
      {step === 2 && activeRx && (
        <div className="pharmiq-card p-6 space-y-6" data-testid="step-2-verify">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#123D46]/10 pb-4">
            <div>
              <h2 className="font-heading text-xl font-extrabold text-[#123D46]">
                Verify Your Medicines
              </h2>
              <p className="text-xs text-[#70817E] mt-1">
                Review, edit, add, or remove extracted medicines. Personal prescription details are hidden.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddMedicine}
              className="rounded-xl border border-[#159B75]/30 bg-[#EAF7F2] px-4 py-2 text-xs font-bold text-[#159B75] inline-flex items-center gap-1.5 hover:bg-[#D7F0E6]"
            >
              <Plus className="w-4 h-4" /> Add Missing Medicine
            </button>
          </div>

          <div className="rounded-xl bg-[#EAF7F2]/70 border border-[#159B75]/20 p-3.5 text-xs text-[#172B2B] flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-[#159B75] shrink-0 mt-0.5" />
            <span>
              Confirming verifies only the medicine names for availability lookup. A licensed pharmacist verifies prescriptions in person before dispensing.
            </span>
          </div>

          {activeRx.ai_job?.notice &&
            !/document_intelligence|azure/i.test(activeRx.ai_job.notice) && (
            <div className="rounded-xl bg-[#FEF6E7] border border-[#E6A23C]/40 p-3.5 text-xs text-[#B87A14] font-medium">
              {activeRx.ai_job.notice}
            </div>
          )}

          {editableItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#123D46]/15 p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-[#123D46]">
                No medicines in list. Add a medicine manually or re-upload your prescription.
              </p>
              <button
                type="button"
                onClick={handleAddMedicine}
                className="rounded-xl bg-[#159B75] px-4 py-2 text-xs font-bold text-white"
              >
                Add Medicine Manually
              </button>
            </div>
          ) : (
            <div className="grid gap-4">
              {editableItems.map((item, idx) => {
                const needsVerification =
                  item.ocr_confidence < 0.72 ||
                  item.review_status === "LOW_CONFIDENCE" ||
                  !item.extracted_name.trim() ||
                  item.extracted_name.toLowerCase() === "needs verification";
                return (
                  <div
                    key={item.id}
                    data-testid={`verify-card-${idx}`}
                    className={`rounded-2xl border p-4 space-y-3 ${
                      needsVerification
                        ? "border-[#E6A23C]/70 bg-[#FEF6E7]/50"
                        : "border-[#123D46]/12 bg-[#F6FAF9]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-heading text-xs font-bold text-[#123D46]">
                          Medicine #{idx + 1}
                        </span>
                        {needsVerification ? (
                          <span className="rounded-full bg-[#FEF0D4] px-2.5 py-0.5 text-[11px] font-bold text-[#B87A14]">
                            Needs verification
                          </span>
                        ) : (
                          <span className="rounded-full bg-[#EAF7F2] px-2.5 py-0.5 text-[11px] font-semibold text-[#21865A]">
                            OCR Confidence {Math.round(item.ocr_confidence * 100)}%
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove medicine ${idx + 1}`}
                        onClick={() => handleRemoveItem(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#D9534F] hover:bg-[#FDF3F2]"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>

                    {needsVerification && (
                      <div className="rounded-xl bg-white border border-[#E6A23C]/50 p-2.5 flex items-center gap-2 text-xs text-[#B87A14] font-medium">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          Medicine name could not be identified confidently. Please check and enter the exact medicine name.
                        </span>
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs">
                      <div className="lg:col-span-2">
                        <label className="block font-semibold text-[#70817E] mb-1">Medicine Name *</label>
                        <input
                          type="text"
                          value={item.extracted_name}
                          onChange={(e) => updateField(idx, "extracted_name", e.target.value)}
                          placeholder="Needs verification — enter medicine name"
                          className="w-full rounded-xl border border-[#123D46]/15 bg-white px-3 py-2 text-xs font-semibold text-[#172B2B]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[#70817E] mb-1">Brand (Optional)</label>
                        <input
                          type="text"
                          value={item.brand_name || ""}
                          onChange={(e) => updateField(idx, "brand_name", e.target.value)}
                          placeholder="If specified"
                          className="w-full rounded-xl border border-[#123D46]/15 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[#70817E] mb-1">Strength</label>
                        <input
                          type="text"
                          value={item.strength || ""}
                          onChange={(e) => updateField(idx, "strength", e.target.value)}
                          placeholder="e.g. 650 mg"
                          className="w-full rounded-xl border border-[#123D46]/15 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-semibold text-[#70817E] mb-1">Form</label>
                          <input
                            type="text"
                            value={item.dosage_form || ""}
                            onChange={(e) => updateField(idx, "dosage_form", e.target.value)}
                            placeholder="Tablet"
                            className="w-full rounded-xl border border-[#123D46]/15 bg-white px-2.5 py-2 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[#70817E] mb-1">Quantity</label>
                          <input
                            type="number"
                            min={1}
                            max={500}
                            value={item.quantity ?? ""}
                            onChange={(e) =>
                              updateField(idx, "quantity", e.target.value ? Number(e.target.value) : null)
                            }
                            placeholder="e.g. 10"
                            className="w-full rounded-xl border border-[#123D46]/15 bg-white px-2.5 py-2 text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Mandatory Bottom Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#123D46]/10">
            <button
              type="button"
              onClick={handleResetToUpload}
              className="rounded-xl border border-[#123D46]/15 bg-white px-5 py-2.5 text-xs font-bold text-[#123D46] hover:bg-[#F6FAF9] inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-4 h-4 text-[#70817E]" /> Re-upload Prescription
            </button>

            <button
              type="button"
              disabled={confirming || editableItems.length === 0}
              onClick={handleConfirmMedicines}
              className="pharmiq-gradient-primary rounded-xl px-6 py-3 text-xs font-bold text-white inline-flex items-center gap-2 shadow-sm hover:opacity-95 disabled:opacity-60"
            >
              {confirming ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Confirming & Detecting Location...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" /> Confirm Medicines
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ======================== STEP 3: NEARBY PHARMACY AVAILABILITY ======================== */}
      {step === 3 && activeRx && (
        <div className="space-y-6" data-testid="step-3-availability">
          <div className="pharmiq-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-heading text-xl font-extrabold text-[#123D46]">
                  Nearby Pharmacy Availability
                </h2>
                <p className="text-xs text-[#70817E] mt-0.5 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#159B75]" />
                  {location.lat !== null
                    ? `Near ${location.label} • Sorted by nearest pharmacy`
                    : "Location permission denied or unset — select your location manually or search all verified pharmacies"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-xl border border-[#123D46]/15 bg-white px-3 py-2 text-xs font-semibold text-[#123D46] inline-flex items-center gap-1 hover:bg-[#F6FAF9]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Edit Verified Medicines
                </button>
                <button
                  type="button"
                  onClick={handleResetToUpload}
                  className="rounded-xl border border-[#123D46]/15 bg-white px-3 py-2 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9]"
                >
                  Re-upload Prescription
                </button>
              </div>
            </div>

            {(locationDeniedNotice || locationError) && location.lat === null && (
              <div className="rounded-xl border border-[#E6A23C]/50 bg-[#FEF6E7] p-3.5 text-xs text-[#B87A14]">
                {locationError || "Location access was unavailable or denied. Choose a location on the map or search your city/area below."}
              </div>
            )}

            {/* Filter & Radius Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#123D46]/8">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Availability filters">
                {[
                  { key: "nearest" as AvailabilityFilter, label: "Nearest pharmacies" },
                  { key: "all_available" as AvailabilityFilter, label: "All medicines available" },
                  { key: "partial" as AvailabilityFilter, label: "Partially available" },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setAvailabilityFilter(f.key)}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      availabilityFilter === f.key
                        ? "bg-[#159B75] text-white"
                        : "bg-[#F6FAF9] text-[#172B2B] hover:bg-[#EAF7F2]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="font-semibold text-[#70817E]">Radius:</label>
                <select
                  aria-label="Search radius"
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(Number(e.target.value))}
                  className="rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-1.5 font-semibold text-[#172B2B]"
                >
                  <option value={10}>10 km</option>
                  <option value={25}>25 km</option>
                  <option value={50}>50 km</option>
                  <option value={100}>100 km</option>
                  <option value={250}>250 km</option>
                </select>
              </div>
            </div>
          </div>

          {availabilityError && (
            <div className="rounded-xl border border-[#D9534F]/40 bg-[#FDF3F2] px-4 py-3 text-xs text-[#D9534F]">
              {availabilityError}
            </div>
          )}

          {searchingPharmacies ? (
            <div className="pharmiq-card p-10 text-center space-y-2">
              <Loader2 className="w-8 h-8 text-[#159B75] animate-spin mx-auto" />
              <p className="text-sm font-semibold text-[#123D46]">
                Checking verified pharmacy inventories near you...
              </p>
            </div>
          ) : pharmacies.length === 0 ? (
            <div className="pharmiq-card p-8 text-center space-y-4">
              <Store className="w-10 h-10 text-[#70817E] mx-auto" />
              <div>
                <p className="text-base font-bold text-[#123D46]">
                  No matching pharmacies found near your location.
                </p>
                <p className="text-xs text-[#70817E] mt-1">
                  Try expanding your search radius or switching to another city/area.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2.5">
                {radiusKm < 100 && (
                  <button
                    type="button"
                    onClick={() => setRadiusKm(100)}
                    className="pharmiq-gradient-primary rounded-xl px-4 py-2 text-xs font-bold text-white"
                  >
                    Expand Radius to 100 km
                  </button>
                )}
                {openLocationSelector && (
                  <button
                    type="button"
                    onClick={openLocationSelector}
                    className="rounded-xl border border-[#123D46]/15 bg-white px-4 py-2 text-xs font-semibold text-[#123D46]"
                  >
                    Change Location
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {pharmacies.map((ph) => (
                <div key={ph.pharmacy_id} className="pharmiq-card p-5 space-y-4" data-testid={`pharmacy-card-${ph.pharmacy_id}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#123D46]/8 pb-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-heading text-lg font-bold text-[#123D46]">
                          {ph.pharmacy_name}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            ph.availability_tier === "ALL_AVAILABLE"
                              ? "bg-[#EAF7F2] text-[#21865A]"
                              : "bg-[#FEF6E7] text-[#B87A14]"
                          }`}
                        >
                          {ph.available_count} / {ph.total_requested} Available
                        </span>
                      </div>
                      <p className="text-xs text-[#70817E] flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#159B75]" /> {ph.address}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-[#70817E]">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5" /> {ph.contact_number}
                        </span>
                        <StatusBadge label={ph.stock_freshness} />
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-2">
                      <span className="font-heading text-sm font-extrabold text-[#159B75]">
                        {ph.distance_km !== null ? `${ph.distance_km} km away` : ph.city}
                      </span>
                      <button
                        type="button"
                        onClick={() => setRouteTarget(ph)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-3 py-1.5 text-xs font-bold text-[#123D46] hover:border-[#159B75] hover:bg-[#EAF7F2]"
                      >
                        <Navigation className="w-3.5 h-3.5 text-[#159B75]" /> Directions
                      </button>
                    </div>
                  </div>

                  {/* Medicine-by-medicine availability */}
                  <div className="divide-y divide-[#123D46]/8">
                    {ph.medicines.map((m) => (
                      <div key={m.prescription_item_id} className="py-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <span className="font-bold text-[#172B2B]">
                              {m.medicine_name} {m.strength || ""} {m.dosage_form ? `(${m.dosage_form})` : ""}
                            </span>
                            {m.brand_name && (
                              <span className="ml-2 text-[#70817E]">• Brand: {m.brand_name}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            {m.status === "AVAILABLE" ? (
                              <>
                                <span className="font-semibold text-[#123D46]">
                                  ₹{Number(m.price || 0).toFixed(2)}
                                </span>
                                <span className="text-[#70817E]">Qty: {m.available_quantity}</span>
                                <span className="rounded-full bg-[#EAF7F2] px-2.5 py-0.5 font-bold text-[#21865A]">
                                  Available
                                </span>
                              </>
                            ) : (
                              <span className="rounded-full bg-[#FDF3F2] px-2.5 py-0.5 font-bold text-[#D9534F]">
                                Out of stock
                              </span>
                            )}
                          </div>
                        </div>

                        {m.status === "OUT_OF_STOCK" && m.alternatives.length > 0 && (
                          <div className="rounded-xl bg-[#FEF6E7]/60 border border-[#E6A23C]/30 p-2.5 text-[11px] text-[#70817E]">
                            <p className="font-semibold text-[#B87A14]">
                              Possible Alternatives (Pharmacist Verification Required — Not Auto-Substituted):
                            </p>
                            <ul className="mt-1 space-y-0.5">
                              {m.alternatives.map((alt, ai) => (
                                <li key={ai}>
                                  {alt.brand_name} ({alt.strength} {alt.dosage_form}) — ₹{alt.price.toFixed(2)} • Qty: {alt.available_quantity}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {routeTarget && (
            <RouteModal
              isOpen={Boolean(routeTarget)}
              onClose={() => setRouteTarget(null)}
              pharmacyName={routeTarget.pharmacy_name}
              pharmacyAddress={routeTarget.address}
              destLat={routeTarget.latitude}
              destLng={routeTarget.longitude}
            />
          )}
        </div>
      )}

      {/* Live Web Camera Capture Modal (Take Photo -> Preview -> Retake / Confirm) */}
      {cameraModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          data-testid="camera-capture-modal"
        >
          <div className="pharmiq-card w-full max-w-lg bg-white p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#123D46]/10 pb-3">
              <div>
                <h2 className="font-heading text-lg font-bold text-[#123D46]">Take Prescription Photo</h2>
                <p className="text-xs text-[#70817E]">
                  Position the prescription clearly inside the frame, capture, then confirm or retake.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close camera"
                onClick={closeCameraModal}
                className="rounded-xl p-1.5 text-[#70817E] hover:bg-[#F6FAF9]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {cameraError ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-[#E6A23C]/50 bg-[#FEF6E7] p-3.5 text-xs text-[#B87A14]">
                  {cameraError}
                </div>
                <label className="cursor-pointer w-full rounded-xl bg-[#159B75] py-2.5 px-4 text-xs font-bold text-white inline-flex items-center justify-center gap-2">
                  <Camera className="w-4 h-4" /> Use Device Camera Picker
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) {
                        handleFileSelect(f);
                        closeCameraModal();
                      }
                    }}
                  />
                </label>
              </div>
            ) : capturedPreviewUrl && capturedCameraFile ? (
              <div className="space-y-4">
                <img
                  src={capturedPreviewUrl}
                  alt="Captured prescription"
                  className="max-h-72 w-full object-contain rounded-xl border border-[#123D46]/15 bg-[#F6FAF9]"
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={openDeviceCamera}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-4 py-2 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Retake Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleFileSelect(capturedCameraFile);
                      closeCameraModal();
                    }}
                    className="pharmiq-gradient-primary inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold text-white"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Confirm Photo
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="relative rounded-xl overflow-hidden bg-black aspect-video flex items-center justify-center">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  {cameraLoading && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-white text-xs gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Starting camera...
                    </div>
                  )}
                </div>
                <canvas ref={canvasRef} className="hidden" />
                <div className="flex justify-between items-center gap-2">
                  <button
                    type="button"
                    onClick={closeCameraModal}
                    className="rounded-xl border border-[#123D46]/15 bg-white px-4 py-2 text-xs font-semibold text-[#123D46]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={cameraLoading}
                    onClick={captureCameraSnapshot}
                    className="pharmiq-gradient-primary inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" /> Capture Photo
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
