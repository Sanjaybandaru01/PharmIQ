import React from "react";

type Tone = "green" | "teal" | "amber" | "red" | "slate";

const TONE_CLASSES: Record<Tone, string> = {
  green: "bg-[#EAF7F2] text-[#21865A] border-[#159B75]/20",
  teal: "bg-[#E6F6F4] text-[#123D46] border-[#27B6A0]/25",
  amber: "bg-[#FEF6E7] text-[#B87A14] border-[#E6A23C]/30",
  red: "bg-[#FCECEC] text-[#B83B37] border-[#D9534F]/30",
  slate: "bg-[#F0F4F3] text-[#4C5E5B] border-[#70817E]/20",
};

export function resolveStatusTone(value: string): Tone {
  const v = value.toUpperCase();
  if (
    v.includes("APPROVED") ||
    v.includes("CONFIRMED") ||
    v.includes("COLLECTED") ||
    v.includes("IN_STOCK") ||
    v.includes("LIVE_INTEGRATED") ||
    v.includes("PATIENT_VERIFIED") ||
    v.includes("VERIFIED") ||
    v.includes("ACTIVE") ||
    v.includes("COMPLETED") ||
    v.includes("READY")
  ) {
    return "green";
  }
  if (v.includes("OWNER_CONFIRMED") || v.includes("PREPARING") || v.includes("PROCESSING")) {
    return "teal";
  }
  if (
    v.includes("PENDING") ||
    v.includes("LOW_STOCK") ||
    v.includes("REVIEW") ||
    v.includes("STALE") ||
    v.includes("LOW_CONFIDENCE")
  ) {
    return "amber";
  }
  if (
    v.includes("REJECTED") ||
    v.includes("OUT_OF_STOCK") ||
    v.includes("UNAVAILABLE") ||
    v.includes("SUSPENDED") ||
    v.includes("FAILED") ||
    v.includes("CANCELLED") ||
    v.includes("EXPIRED")
  ) {
    return "red";
  }
  return "slate";
}

export function StatusBadge({
  label,
  tone,
}: {
  label: string;
  tone?: Tone;
}) {
  const resolved = tone || resolveStatusTone(label);
  const formatted = label.replaceAll("_", " ");
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${TONE_CLASSES[resolved]}`}
    >
      {formatted}
    </span>
  );
}
