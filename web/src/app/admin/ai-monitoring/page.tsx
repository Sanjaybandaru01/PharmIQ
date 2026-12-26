"use client";

import React, { useEffect, useState } from "react";
import { BrainCircuit } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { StatusBadge } from "@/components/ui/StatusBadge";

export default function AdminAIMonitoringPage() {
  const [metrics, setMetrics] = useState<any>(null);

  useEffect(() => {
    apiFetch("/admin/ai/metrics")
      .then((res) => setMetrics(res))
      .catch(() => {});
  }, []);

  if (!metrics) {
    return <div className="p-8 text-center text-sm text-[#70817E]">Loading AI metrics...</div>;
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[#EAF7F2] text-[#159B75] flex items-center justify-center">
          <BrainCircuit className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[#123D46]">
            AI OCR & Matching Telemetry
          </h1>
          <p className="text-xs text-[#70817E]">
            Aggregated confidence & correction metrics. Patient prescription PHI is never exposed in analytics.
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Total OCR Jobs", val: metrics.total_ocr_jobs },
          { label: "Successful Extractions", val: metrics.successful_extractions },
          { label: "Review Required / Low Conf.", val: metrics.low_confidence_or_review_required },
          { label: "Patient Corrections", val: metrics.patient_corrections_recorded },
        ].map((k) => (
          <div key={k.label} className="pharmiq-card p-5">
            <p className="text-xs text-[#70817E] font-medium">{k.label}</p>
            <p className="font-heading text-2xl font-extrabold text-[#123D46] mt-1">{k.val}</p>
          </div>
        ))}
      </div>

      <div className="pharmiq-card p-5 flex flex-wrap gap-6 text-xs">
        <span>Avg OCR Confidence: <strong className="text-[#159B75]">{Math.round(metrics.avg_ocr_confidence * 100)}%</strong></span>
        <span>Avg Formulation Match Confidence: <strong className="text-[#159B75]">{Math.round(metrics.avg_matching_confidence * 100)}%</strong></span>
        <span>Failed Jobs: <strong className="text-[#D9534F]">{metrics.failed_jobs}</strong></span>
      </div>

      <div className="pharmiq-card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#123D46]/10 bg-[#F6FAF9] text-[#70817E] uppercase">
            <tr>
              <th className="px-4 py-3">Job ID</th>
              <th className="px-4 py-3">Provider</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Professional Review</th>
              <th className="px-4 py-3">Corrections</th>
              <th className="px-4 py-3">Latency</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#123D46]/8">
            {metrics.recent_jobs.map((j: any) => (
              <tr key={j.id}>
                <td className="px-4 py-3 font-mono">{j.id.slice(0, 8)}</td>
                <td className="px-4 py-3">
                  {j.provider_name === "tesseract_ocr" ? "Tesseract OCR" : j.provider_name} ({j.model_version})
                </td>
                <td className="px-4 py-3"><StatusBadge label={j.status} /></td>
                <td className="px-4 py-3">{j.requires_professional_review ? "Required" : "No"}</td>
                <td className="px-4 py-3">{j.correction_count}</td>
                <td className="px-4 py-3">{j.processing_ms ?? "—"} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
